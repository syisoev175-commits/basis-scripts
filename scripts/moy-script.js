// ============================================================
// СТОЛЫ: умная расстановка — v58
//   - Умная расстановка: перебор вариантов, запреты, штрафы
//   - Галочки «ряд X/Z» убраны — скрипт сам решает, что куда
//   - Посудомойка: выбор файла по ширине (450/600), сторона
//   - Кулинарный стол: буферный стол >=150 между ним и мойкой,
//     пеналом, холодильником и стеной
//   - Холодильник: минимум 400 мм стола между ним и мойкой
//   - Пенал: не вплотную к мойке (минимум стол 150)
//   - Отчёт о выборе — в логе
// ============================================================

// ================= [1] КОНСТАНТЫ =================
var FILE_OPTIONS = 'Настройки_Столы.xml';
var FRAG_LEFT   = 'Стол Мойка Угол Л1';
var FRAG_RIGHT  = 'Стол Мойка Угол П1';
var FRAG_FRIDGE = 'Холодильник 600 мм';
var FRAG_PENAL  = 'Пенал 1 ящик';
var FRAG_OVEN   = 'Стол Под Духовку';   // кулинарный стол
var DW_FILE_450 = 'Посудомойка 450';
var DW_FILE_600 = 'Посудомойка 600';
var OVEN_W      = 600;
var FRIDGE_W    = 600;
var PENAL_NOM_W = 450;   // номинал для планирования; фактическая ширина меряется при монтаже
var MIN_TABLE_W = 150;
var MAX_UNIFORM_W = 870;
var STANDARD_W = 600;
var MIN_GAP_SINK = 150;
var ONE_TABLE_MAX = 600;
var MAX_SINK_W = 1200;
var PLUG_PR_NAME = 'Бок Пр Верх Пл';
var PLUG_LV_NAME = 'Бок ЛВ верх Пл';
var DEFAULT_ROW_H = 822;

// Повороты рядов (проверено на сцене: одинаковы для обоих углов)
var ROW_CFG = { X: { rot: 180 }, Z: { rot: -90 } };

// ---- Правила умной расстановки ----
var FRIDGE_SINK_MIN    = 400;  // мин. стол между мойкой и холодильником
var PEN_FRIDGE_NOT_EDGE = 50;  // штраф: холодильник не на краю ряда
var PEN_PENAL_STEP     = 20;   // штраф: пенал на каждый модуль дальше от края (стены)
var PEN_DW_WITH_FRIDGE = 30;   // штраф: посудомойка в одном ряду с холодильником
var BONUS_OVEN_TABLE   = -30;  // бонус: стол >=600 между мойкой и кулинарным столом
var PEN_GAP_PER_MM     = 0.1;  // штраф за каждый мм незаполненного зазора в рядах

// ================= [2] ПАРАМЕТРЫ =================
var props = Action.Properties;
try { props.Clear(); } catch (e) {}

function newComboSafe(name, optionsArr, def) {
    try {
        var c = props.NewCombo(name, optionsArr);
        c.Value = def; c.Store = true;
        return c;
    } catch (e) {
        var s = props.NewString(name + ' (вручную: ' + optionsArr.join(' / ') + ')', def);
        s.Store = true;
        return s;
    }
}

var pDirLow = props.NewSelector('Папка «Гола низ»', '');
pDirLow.Store = true;
pDirLow.OnClick = function () {
    var v = system.askFolder('Папка «Гола низ»', pDirLow.Value);
    if (v) pDirLow.Value = v;
};

var pDirHigh = props.NewSelector('Папка «Гола верх»', '');
pDirHigh.Store = true;
pDirHigh.OnClick = function () {
    var v = system.askFolder('Папка «Гола верх»', pDirHigh.Value);
    if (v) pDirHigh.Value = v;
};

var pDirPlug = props.NewSelector('Папка «Заглушка»', '');
pDirPlug.Store = true;
pDirPlug.OnClick = function () {
    var v = system.askFolder('Папка «Заглушка»', pDirPlug.Value);
    if (v) pDirPlug.Value = v;
};

var pFridge = props.NewBool('Холодильник', false); pFridge.Store = true;
var pOven   = props.NewBool('Кулинарный стол (духовка)', false); pOven.Store = true;
var pPenal  = props.NewBool('Пенал', false); pPenal.Store = true;
var pDw     = props.NewBool('Посудомойка', false); pDw.Store = true;
var pDwWidth = newComboSafe('Посудомойка: ширина', ['450', '600'], '450');
var pDwSide  = newComboSafe('Посудомойка: сторона', ['Авто', 'Ряд X', 'Ряд Z'], 'Авто');

var pCornerRight = props.NewBool('Угол правый', false); pCornerRight.Store = true;
var pPlugPR = props.NewBool('Заглушка ПР', false); pPlugPR.Store = true;
var pPlugLV = props.NewBool('Заглушка ЛВ', false); pPlugLV.Store = true;
var pPlugThickness = props.NewString('Толщина заглушки, мм', '18'); pPlugThickness.Store = true;
var pRowHeight = props.NewString('Высота ряда, мм', '' + DEFAULT_ROW_H); pRowHeight.Store = true;
var pTableName = props.NewString('Имя стола', 'Стол'); pTableName.Store = true;

var pBtnCheck = props.NewButton('Проверить пути');
var pBtnRun   = props.NewButton('Собрать кухню');

function B(p) { return p.Value === true; }
function Bnum(p) {
    if (!p) return 18;
    var v = parseFloat('' + p.Value);
    return isNaN(v) ? 18 : v;
}
function Hnum(p) {
    if (!p) return DEFAULT_ROW_H;
    var v = parseFloat('' + p.Value);
    return isNaN(v) ? DEFAULT_ROW_H : v;
}

// ================= [3] УТИЛИТЫ =================
function normPath(p) {
    p = ('' + p).trim().replace(/\//g, '\\');
    if (p.length > 3 && p.charAt(p.length - 1) === '\\') p = p.substring(0, p.length - 1);
    return p;
}

function baseName(file) { return file.substring(file.lastIndexOf('\\') + 1); }

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function stripNum(nm) {
    var m = ('' + nm).match(/^\s*\d+\s*.\s*/);
    return m ? ('' + nm).substring(m[0].length) : '' + nm;
}

var FS_LAST_ERROR = '';
function folderExists(dir) {
    FS_LAST_ERROR = '';
    try { return fs.existsSync(dir); } catch (e) { FS_LAST_ERROR = 'existsSync: ' + e; return null; }
}

function checkFolder(path, label, lines) {
    path = normPath(path || '');
    if (!path) { lines.push(label + ': путь НЕ задан'); return false; }
    var ok = folderExists(path);
    if (ok === true)  { lines.push(label + ': ок — ' + path); return true; }
    if (ok === false) { lines.push(label + ': папка НЕ найдена — ' + path); return false; }
    return true;
}

function listFiles(dir) {
    var names = [];
    try {
        var arr = fs.readdirSync(dir);
        for (var i = 0; i < arr.length; i++) names.push('' + arr[i]);
        names.sort();
    } catch (e) {}
    return names;
}

function findFragmentFile(dir, targetName, excl) {
    var names = listFiles(normPath(dir));
    if (names.length === 0) return null;
    var t = ('' + targetName).toLowerCase();
    var ex = [];
    if (excl) for (var x = 0; x < excl.length; x++) ex.push(('' + excl[x]).toLowerCase());
    var exact = null, partial = null;
    for (var i = 0; i < names.length; i++) {
        var n = names[i];
        var dot = n.lastIndexOf('.');
        var base = (dot > 0) ? n.substring(0, dot) : n;
        var bl = base.toLowerCase();
        var skip = false;
        for (var e = 0; e < ex.length; e++) if (bl.indexOf(ex[e]) >= 0) { skip = true; break; }
        if (skip) continue;
        if (bl === t) { exact = normPath(dir) + '\\' + n; break; }
        if (!partial && bl.indexOf(t) >= 0) partial = normPath(dir) + '\\' + n;
    }
    return exact || partial || null;
}

function nmOf(o) { try { return '' + o.Name; } catch (e) { return '?'; } }
function lowOf(o) { return nmOf(o).toLowerCase(); }
function r1(n) { return Math.round(n * 10) / 10; }
function emsg(e) { return e && e.message ? e.message : '' + e; }

function boxOf(o) {
    var a = o.GabMin, b = o.GabMax;
    return {
        min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
        max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) }
    };
}

function mergeBox(r, b) {
    if (!r) return { min: { x: b.min.x, y: b.min.y, z: b.min.z }, max: { x: b.max.x, y: b.max.y, z: b.max.z } };
    r.min.x = Math.min(r.min.x, b.min.x); r.min.y = Math.min(r.min.y, b.min.y); r.min.z = Math.min(r.min.z, b.min.z);
    r.max.x = Math.max(r.max.x, b.max.x); r.max.y = Math.max(r.max.y, b.max.y); r.max.z = Math.max(r.max.z, b.max.z);
    return r;
}

function isFrameObj(o) { try { return lowOf(o).indexOf('габаритн') >= 0; } catch (e) { return false; } }

function childrenOf(obj) {
    var list = [];
    try {
        if (obj.Count && obj.Count > 0) for (var i = 0; i < obj.Count; i++) {
            try { var ch = obj.Objects[i]; if (ch) list.push(ch); } catch (e) {}
        }
    } catch (e) {}
    return list;
}

function topBoxOf(o) {
    var kids = childrenOf(o);
    var frame = null;
    for (var i = 0; i < kids.length; i++) { if (isFrameObj(kids[i])) { frame = kids[i]; break; } }
    if (frame) return boxOf(frame);
    if (isFrameObj(o)) return boxOf(o);
    if (kids.length > 0) {
        var r = null;
        for (var j = 0; j < kids.length; j++) { try { r = mergeBox(r, boxOf(kids[j])); } catch (e2) {} }
        if (r) return r;
    }
    return boxOf(o);
}

function measAll(objs) {
    var r = null;
    for (var i = 0; i < objs.length; i++) { try { r = mergeBox(r, topBoxOf(objs[i])); } catch (e) {} }
    return r;
}

function axMin(box, axis) { return (axis === 'X') ? box.min.x : box.min.z; }
function axMax(box, axis) { return (axis === 'X') ? box.max.x : box.max.z; }
function axSpan(box, axis) { return axMax(box, axis) - axMin(box, axis); }
function boxHeight(b) { return b ? (b.max.y - b.min.y) : -1; }

function sceneBounds() {
    try {
        var a = Model.GMin, b = Model.GMax;
        if (a && b) return {
            min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
            max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) }
        };
    } catch (e) {}
    var tops = childrenOf(Model);
    var r = null;
    for (var i = 0; i < tops.length; i++) { try { r = mergeBox(r, topBoxOf(tops[i])); } catch (e2) {} }
    return r;
}

// ================= [4] ЗАГРУЗКА, СДВИГИ, ПОСТАНОВКА =================
function shiftAll(objs, dx, dy, dz) {
    var failed = [], okCount = 0;
    for (var i = 0; i < objs.length; i++) {
        var done = false;
        try {
            Undo.RecursiveChanging(objs[i]);
            objs[i].PositionX += dx; objs[i].PositionY += dy; objs[i].PositionZ += dz;
            done = true;
        } catch (e1) {
            try { objs[i].Move(dx, dy, dz); done = true; } catch (e3) {}
        }
        if (done) okCount++; else failed.push(nmOf(objs[i]));
    }
    return { okCount: okCount, failed: failed };
}

function shiftBox(box, dx, dy, dz) {
    return {
        min: { x: box.min.x + dx, y: box.min.y + dy, z: box.min.z + dz },
        max: { x: box.max.x + dx, y: box.max.y + dy, z: box.max.z + dz }
    };
}

// ================= [4a] МОНТАЖ (одна хост-панель на весь скрипт) =================
function createHostPanel() {
    try { Undo.Changing(Model); } catch (eU) {}
    var host = null;
    try {
        host = AddFrontPanel(100, 100);
        host.Name = "Host_Panel_For_All";
        host.Build();
        Action.Commit();
    } catch (e) {
        throw new Error('Не удалось создать хост-панель: ' + emsg(e));
    }
    return host;
}

function deleteHostPanel() {
    try {
        for (var i = 0; i < Model.Count; i++) {
            if (Model.Objects[i].Name === "Host_Panel_For_All") {
                DeleteObject(Model.Objects[i]);
                Action.Commit();
                break;
            }
        }
    } catch (e) {}
}

function mountFragment(file, host, lines) {
    try { Undo.Changing(Model); } catch (eU) {}
    var countBefore = 0;
    try { countBefore = Model.Count; } catch (e) {}

    var furn = null;
    try { furn = OpenFurniture(file); } catch (e1) {
        throw new Error('OpenFurniture отказ: ' + file);
    }

    try { furn.Mount1(host, 0, 0, 0, 0); } catch (e2) {
        throw new Error('Mount1 отказ: ' + file);
    }
    Action.Commit();

    // Поиск новенького С КОНЦА модели
    var added = [];
    try {
        for (var i = Model.Count - 1; i >= countBefore; i--) {
            added.unshift(Model.Objects[i]);
        }
    } catch (e) {}

    if (added.length === 0) throw new Error('Mount1 не добавил объект: ' + file);

    // Перемещение на верхний уровень если нужно
    for (var i = 0; i < added.length; i++) {
        var isTop = false;
        try { isTop = (added[i].Owner === Model); } catch (eO) {}
        if (!isTop) {
            try {
                Undo.RecursiveChanging(added[i]);
                added[i].ReTransform(added[i].Owner, Model);
            } catch (eR) {
                try {
                    Undo.RecursiveChanging(added[i]);
                    added[i].Owner = Model;
                } catch (eR2) {}
            }
        }
    }

    return added;
}

function rotateFragment(added, deg, lines) {
    var done = 0, failed = 0;
    for (var i = 0; i < added.length; i++) {
        var ok = false;
        try {
            Undo.RecursiveChanging(added[i]);
            added[i].RotateY(deg);
            Action.Commit();
            ok = true;
        } catch (e1) {}
        if (!ok) {
            try {
                Undo.RecursiveChanging(added[i]);
                added[i].Rotate(deg, Axis_Y);
                Action.Commit();
                ok = true;
            } catch (e2) {}
        }
        if (ok) done++; else failed++;
    }
    return done;
}

function placeFragment(added, targetBox, refBox, rowAxis, lines) {
    var box = measAll(added);
    if (!box) throw new Error('Нет габаритов для позиционирования');

    var dx = 0, dy = 0, dz = 0;

    if (rowAxis === 'X') {
        dx = targetBox.min.x - box.min.x;
        dy = (refBox ? refBox.min.y : 0) - box.min.y;
        dz = (refBox ? refBox.min.z : 0) - box.min.z;
    } else {
        dz = targetBox.min.z - box.min.z;
        dy = (refBox ? refBox.min.y : 0) - box.min.y;
        dx = (refBox ? refBox.min.x : 0) - box.min.x;
    }
    var res = shiftAll(added, dx, dy, dz);
    if (res.okCount === 0) throw new Error('Сдвинуть не удалось');

    Action.Commit();

    return shiftBox(box, dx, dy, dz);
}

// ================= [4b] РАСТЯЖЕНИЕ =================
function localDirAxis(obj, worldAxis) {
    var wx = (worldAxis === 'X') ? 1 : 0;
    var wz = (worldAxis === 'Z') ? 1 : 0;
    var p1 = null, p2 = null;
    try { p1 = obj.ToObject(NewVector(0, 0, 0)); } catch (e) {}
    try { p2 = obj.ToObject(NewVector(wx, 0, wz)); } catch (e2) {}
    if (!p1 || !p2) return null;
    var dx = p2.x - p1.x, dy = p2.y - p1.y, dz = p2.z - p1.z;
    var ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    if (ax >= ay && ax >= az) return 'X';
    if (az >= ay && az >= ax) return 'Z';
    return null;
}

function localAxesOf(obj, rowAxis, depthAxis) {
    var row = localDirAxis(obj, rowAxis);
    var depth = localDirAxis(obj, depthAxis);
    if (!row) return null;
    return { row: row, depth: depth || (row === 'X' ? 'Z' : 'X') };
}

function stretchVecObj(o, w, dep, hWorld, rowAxis, depthAxis) {
    var vy = (hWorld > 0.5) ? hWorld : 0;
    var la = localAxesOf(o, rowAxis, depthAxis);
    var vx = 0, vz = 0;
    if (!la) {
        if (rowAxis === 'X') vx = w; else vz = w;
        if (depthAxis === 'X') vx = dep; else vz = dep;
        return { v: NewVector(vx, vy, vz), localRow: null, localDepth: null };
    }
    if (la.row === 'X') vx = w; else if (la.row === 'Z') vz = w;
    if (la.depth === 'X') vx = dep; else if (la.depth === 'Z') vz = dep;
    return { v: NewVector(vx, vy, vz), localRow: la.row, localDepth: la.depth };
}

function stretchFragment(added, targetW, rowAxis, lines) {
    targetW = Math.round(targetW);
    var out = { ok: false, width: -1 };
    var depthAxis = (rowAxis === 'X') ? 'Z' : 'X';
    var before = measAll(added);
    if (!before) return out;

    if (added.length === 1) {
        var dep = axSpan(before, depthAxis);
        var h = boxHeight(before);
        var sv = stretchVecObj(added[0], targetW, dep, h, rowAxis, depthAxis);

        try { Undo.RecursiveChanging(added[0]); } catch (eU) {}
        var done = false;
        try { added[0].ElasticResize(sv.v); done = true; } catch (e3) { done = false; }

        if (done) {
            var b1 = measAll(added);
            var w1 = axSpan(b1, rowAxis);
            if (w1 > 0 && Math.abs(w1 - targetW) <= 2) {
                out.ok = true;
                out.width = w1;
            }
        } else {
            try {
                added[0].Resize(sv.v);
                var b2 = measAll(added);
                var w2 = axSpan(b2, rowAxis);
                if (w2 > 0 && Math.abs(w2 - targetW) <= 2) {
                    out.ok = true;
                    out.width = w2;
                }
            } catch (e4) {}
        }
    }

    return out;
}

function stretchRowHeight(added, targetH, lines) {
    var out = { ok: false, before: -1, after: -1 };
    if (!added || added.length === 0) return out;
    targetH = Math.round(targetH);
    if (targetH < 10) return out;

    var before = measAll(added);
    if (!before) return out;
    var curH = boxHeight(before);
    out.before = curH;
    if (curH <= 0) return out;
    if (Math.abs(curH - targetH) <= 2) { out.ok = true; out.after = curH; return out; }

    var sv = stretchVecObj(added[0], 0, 0, targetH, 'X', 'Z');
    try { Undo.RecursiveChanging(added[0]); } catch (eU) {}
    var done = false;
    try { added[0].ElasticResize(sv.v); done = true; } catch (e1) { done = false; }
    if (!done) { try { added[0].Resize(sv.v); done = true; } catch (e2) {} }
    if (!done) return out;

    var after = measAll(added);
    if (!after) return out;

    // Корректировка позиции если сдвинулась
    if (Math.abs(after.min.y - before.min.y) > 0.5) {
        shiftAll(added, 0, before.min.y - after.min.y, 0);
        after = measAll(added) || after;
    }

    out.after = boxHeight(after);
    out.ok = (out.after > 0 && Math.abs(out.after - targetH) <= 2);
    return out;
}

function stretchSinkAlong(sinkAdded, sinkBox, delta, rowAxis, lines) {
    if (Math.abs(delta) < 2) return true;
    var depthAxis = (rowAxis === 'X') ? 'Z' : 'X';
    var spanRow = axSpan(sinkBox, rowAxis);
    var spanDep = axSpan(sinkBox, depthAxis);
    if (spanRow <= spanDep) { lines.push('   мойка не вытянута вдоль ' + rowAxis); return false; }

    var targetW = Math.round(spanRow + delta);
    if (targetW < MIN_TABLE_W || targetW > MAX_SINK_W) {
        lines.push('   мойка: целевая ширина ' + targetW + ' вне пределов');
        return false;
    }

    var h = boxHeight(sinkBox);
    var sv = stretchVecObj(sinkAdded[0], targetW, spanDep, h, rowAxis, depthAxis);
    try { Undo.RecursiveChanging(sinkAdded[0]); } catch (eU) {}
    var ok = false;
    try { sinkAdded[0].ElasticResize(sv.v); ok = true; } catch (e1) {}
    if (!ok) { try { sinkAdded[0].Resize(sv.v); ok = true; } catch (e2) {} }
    if (!ok) { lines.push('   мойка: отказ растяжения'); return false; }

    var newBox = measAll(sinkAdded);
    lines.push('   мойка растянута: ' + r1(spanRow) + ' -> ' + r1(newBox ? axSpan(newBox, rowAxis) : -1));
    return true;
}

// ================= [4c] УМНАЯ РАССТАНОВКА =================
// Ключи модулей: 'fridge', 'oven' (кулинарный стол), 'penal', 'dw' (посудомойка)
// Порядок в ряду: от СТЕНЫ к МОЙКЕ (индекс 0 — у стены, последний — у мойки)

var DW_W_CUR = 450;   // фактическая ширина посудомойки, выставляется перед решением
var DW_FILE_CUR = DW_FILE_450;

function itemWidth(key) {
    if (key === 'fridge') return FRIDGE_W;
    if (key === 'oven') return OVEN_W;
    if (key === 'penal') return PENAL_NOM_W;
    if (key === 'dw') return DW_W_CUR;
    return 0;
}
function itemLabel(key) {
    if (key === 'fridge') return 'холодильник';
    if (key === 'oven') return 'кулинарный стол';
    if (key === 'penal') return 'пенал';
    if (key === 'dw') return 'посудомойка ' + DW_W_CUR;
    return 'стол';
}

function sumWidths(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s;
}

// Минимальная ширина столов между двумя соседями ряда
function segMinWidth(a, b) {
    function hardNeighbor(t) { return t === 'sink' || t === 'wall' || t === 'fridge' || t === 'penal'; }
    // Буфер кулинарного стола: мойка, пенал, холодильник, стена (посудомойка — нет)
    if (a === 'oven' && hardNeighbor(b)) return MIN_TABLE_W;
    if (b === 'oven' && hardNeighbor(a)) return MIN_TABLE_W;
    if ((a === 'fridge' && b === 'sink') || (b === 'fridge' && a === 'sink')) return FRIDGE_SINK_MIN;
    if ((a === 'penal' && b === 'sink') || (b === 'penal' && a === 'sink')) return MIN_TABLE_W;
    return 0;
}

// Раскладка одного ряда: items — ключи от стены к мойке
function calcUniformity(widths) {
    if (widths.length === 0) return 0;
    var min = widths[0], max = widths[0];
    for (var i = 1; i < widths.length; i++) {
        if (widths[i] < min) min = widths[i];
        if (widths[i] > max) max = widths[i];
    }
    return max - min;
}

function tablesForRestNew(rest, allowStretch) {
    if (allowStretch === undefined) allowStretch = true;
    rest = Math.round(rest);

    if (rest <= 0) return { widths: [], needsSinkStretch: false, stretchAmount: 0, uniformity: 0 };

    if (rest <= ONE_TABLE_MAX) {
        return { widths: [Math.max(MIN_TABLE_W, rest)], needsSinkStretch: false, stretchAmount: 0, uniformity: 0 };
    }

    var resultA = null;
    var countA = Math.floor(rest / STANDARD_W);
    var remainderA = rest - countA * STANDARD_W;

    if (remainderA === 0 && countA > 0) {
        var widthsA = [];
        for (var i = 0; i < countA; i++) widthsA.push(STANDARD_W);
        resultA = { widths: widthsA, needsSinkStretch: false, stretchAmount: 0, uniformity: 0 };
    } else if (countA > 0 && remainderA > 0) {
        var neededStretch = STANDARD_W - remainderA;
        var newRest = rest + neededStretch;
        var newCount = Math.floor(newRest / STANDARD_W);
        var newRemainder = newRest - newCount * STANDARD_W;

        if (allowStretch && newRemainder === 0 && newCount > 0 && newRest <= MAX_SINK_W) {
            var widthsA2 = [];
            for (var j = 0; j < newCount; j++) widthsA2.push(STANDARD_W);
            resultA = { widths: widthsA2, needsSinkStretch: true, stretchAmount: neededStretch, uniformity: 0 };
        }
    }

    var resultB = null;
    var countB = Math.ceil(rest / MAX_UNIFORM_W);
    var widthB = Math.floor(rest / countB);

    if (widthB >= MIN_TABLE_W) {
        var widthsB = [];
        for (var k = 0; k < countB; k++) widthsB.push(widthB);

        var totalAssigned = widthB * countB;
        var leftover = rest - totalAssigned;

        if (leftover > 0) {
            var extraPerTable = Math.floor(leftover / countB);
            var finalLeftover = leftover % countB;
            for (var m = 0; m < countB; m++) {
                widthsB[m] += extraPerTable;
                if (m < finalLeftover) widthsB[m] += 1;
            }
        }

        resultB = { widths: widthsB, needsSinkStretch: false, stretchAmount: 0, uniformity: calcUniformity(widthsB) };
    }

    if (resultA && resultB) {
        if (resultA.uniformity < resultB.uniformity ||
            (resultA.uniformity === resultB.uniformity && resultA.uniformity === 0)) {
            return resultA;
        } else {
            return resultB;
        }
    } else if (resultA) {
        return resultA;
    } else if (resultB) {
        return resultB;
    } else {
        return { widths: [Math.max(MIN_TABLE_W, rest)], needsSinkStretch: false, stretchAmount: 0, uniformity: 0 };
    }
}

function allocateRow(items, R) {
    var n = items.length;
    var bounds = ['wall'];
    for (var i = 0; i < n; i++) bounds.push(items[i]);
    bounds.push('sink');

    var mins = [], totalMin = 0;
    for (var s = 0; s <= n; s++) {
        var m = segMinWidth(bounds[s], bounds[s + 1]);
        mins.push(m); totalMin += m;
    }
    var fixedW = 0;
    for (var f = 0; f < n; f++) fixedW += itemWidth(items[f]);
    if (R < fixedW + totalMin) return null; // не влезает

    var remaining = Math.round(R - fixedW - totalMin);
    var nSeg = n + 1;
    var segSpace = [];
    for (var a = 0; a < nSeg; a++) segSpace.push(mins[a]);
    var base = Math.floor(remaining / nSeg);
    var rem = remaining - base * nSeg;
    for (var b2 = 0; b2 < nSeg; b2++) { segSpace[b2] += base; if (b2 < rem) segSpace[b2] += 1; }

    var plan = [], gap = 0, stretchCount = 0;
    for (var c = 0; c <= n; c++) {
        if (segSpace[c] >= MIN_TABLE_W) {
            var tp = tablesForRestNew(segSpace[c], false);
            for (var t = 0; t < tp.widths.length; t++) {
                plan.push({ key: 'table', w: tp.widths[t], label: 'стол', stretch: true });
                stretchCount++;
            }
            gap += segSpace[c] - sumWidths(tp.widths);
        } else {
            gap += segSpace[c];
        }
        if (c < n) {
            plan.push({ key: items[c], w: itemWidth(items[c]), label: itemLabel(items[c]), stretch: false });
        }
    }
    return { plan: plan, gap: gap, stretchCount: stretchCount };
}

function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    var res = [];
    for (var i = 0; i < arr.length; i++) {
        var rest = arr.slice(); rest.splice(i, 1);
        var subs = permutations(rest);
        for (var j = 0; j < subs.length; j++) {
            res.push([arr[i]].concat(subs[j]));
        }
    }
    return res;
}

function enumerateAssignments(keys) {
    var res = [];
    function rec(i, ax, az) {
        if (i === keys.length) { res.push({ X: ax, Z: az }); return; }
        var a2 = ax.slice(); a2.push(keys[i]); rec(i + 1, a2, az);
        var z2 = az.slice(); z2.push(keys[i]); rec(i + 1, ax, z2);
    }
    rec(0, [], []);
    return res;
}

function dwPositionOk(items) {
    for (var i = 0; i < items.length; i++) {
        if (items[i] === 'dw' && i !== items.length - 1) return false;
    }
    return true;
}

// Столы между кулинарным столом и мойкой (для бонуса)
function ovenSinkTables(plan) {
    var idx = -1;
    for (var i = 0; i < plan.length; i++) if (plan[i].key === 'oven') { idx = i; break; }
    if (idx < 0) return -1;
    var s = 0;
    for (var j = idx + 1; j < plan.length; j++) {
        if (plan[j].key !== 'table') return s;
        s += plan[j].w;
    }
    return s;
}

function variantPenalty(ordX, ordZ, rx, rz) {
    var p = 0, det = [];

    // Холодильник: на краю ряда (у стены) — 0, иначе штраф
    function fridgePen(items, rowName) {
        for (var i = 0; i < items.length; i++) if (items[i] === 'fridge') {
            if (i === 0) { det.push('  холодильник: ряд ' + rowName + ', у стены (штраф 0)'); return 0; }
            det.push('  холодильник: ряд ' + rowName + ', не на краю (+' + PEN_FRIDGE_NOT_EDGE + ')');
            return PEN_FRIDGE_NOT_EDGE;
        }
        return 0;
    }
    // Пенал: чем дальше от стены, тем больше штраф
    function penalPen(items, rowName) {
        for (var i = 0; i < items.length; i++) if (items[i] === 'penal') {
            if (i === 0) { det.push('  пенал: ряд ' + rowName + ', у стены (штраф 0)'); return 0; }
            det.push('  пенал: ряд ' + rowName + ', отступ от стены ' + i + ' мод. (+' + (PEN_PENAL_STEP * i) + ')');
            return PEN_PENAL_STEP * i;
        }
        return 0;
    }

    p += fridgePen(ordX, 'X') + fridgePen(ordZ, 'Z');
    p += penalPen(ordX, 'X') + penalPen(ordZ, 'Z');

    // Посудомойка в одном ряду с холодильником
    var dwInX = ordX.indexOf('dw') >= 0, dwInZ = ordZ.indexOf('dw') >= 0;
    if (dwInX && ordX.indexOf('fridge') >= 0) { p += PEN_DW_WITH_FRIDGE; det.push('  посудомойка: в ряду X с холодильником (+' + PEN_DW_WITH_FRIDGE + ')'); }
    if (dwInZ && ordZ.indexOf('fridge') >= 0) { p += PEN_DW_WITH_FRIDGE; det.push('  посудомойка: в ряду Z с холодильником (+' + PEN_DW_WITH_FRIDGE + ')'); }
    if (dwInX) det.push('  посудомойка: ряд X, у мойки (штраф 0)');
    if (dwInZ) det.push('  посудомойка: ряд Z, у мойки (штраф 0)');

    // Бонус: стол >=600 между мойкой и кулинарным столом
    var tX = ovenSinkTables(rx.plan), tZ = ovenSinkTables(rz.plan);
    if (tX >= 600) { p += BONUS_OVEN_TABLE; det.push('  кулинарный стол: ряд X, рабочих столов до мойки ' + tX + ' мм (бонус ' + BONUS_OVEN_TABLE + ')'); }
    if (tZ >= 600) { p += BONUS_OVEN_TABLE; det.push('  кулинарный стол: ряд Z, рабочих столов до мойки ' + tZ + ' мм (бонус ' + BONUS_OVEN_TABLE + ')'); }

    // Зазоры
    var gapTotal = rx.gap + rz.gap;
    if (gapTotal > 0) { p += gapTotal * PEN_GAP_PER_MM; det.push('  зазоры в рядах: ' + r1(gapTotal) + ' мм (+' + r1(gapTotal * PEN_GAP_PER_MM) + ')'); }

    return { total: p, stretch: rx.stretchCount + rz.stretchCount, details: det };
}

function solveLayout(keys, RX, RZ, dwSide, lines) {
    var considered = 0, rejectedRules = 0, rejectedFit = 0;
    var assigns = enumerateAssignments(keys);
    var best = null;

    for (var i = 0; i < assigns.length; i++) {
        var asg = assigns[i];
        if (dwSide === 'Ряд X' && asg.Z.indexOf('dw') >= 0) continue;
        if (dwSide === 'Ряд Z' && asg.X.indexOf('dw') >= 0) continue;

        var permsX = permutations(asg.X);
        var permsZ = permutations(asg.Z);

        for (var px = 0; px < permsX.length; px++) {
            for (var pz = 0; pz < permsZ.length; pz++) {
                considered++;
                var ordX = permsX[px], ordZ = permsZ[pz];

                if (!dwPositionOk(ordX) || !dwPositionOk(ordZ)) { rejectedRules++; continue; }

                var rx = allocateRow(ordX, RX);
                var rz = allocateRow(ordZ, RZ);
                if (!rx || !rz) { rejectedFit++; continue; }

                var pen = variantPenalty(ordX, ordZ, rx, rz);
                if (!best || pen.total < best.total - 1e-9 ||
                    (Math.abs(pen.total - best.total) < 1e-9 && pen.stretch < best.stretch)) {
                    best = {
                        total: pen.total, stretch: pen.stretch, details: pen.details,
                        ordX: ordX, ordZ: ordZ, rowX: rx, rowZ: rz
                    };
                }
            }
        }
    }

    lines.push('');
    lines.push('=== УМНАЯ РАССТАНОВКА ===');
    if (keys.length === 0) lines.push('Объекты: только столы');
    else {
        var ks = [];
        for (var k = 0; k < keys.length; k++) ks.push(itemLabel(keys[k]));
        lines.push('Объекты: ' + ks.join(', '));
    }
    lines.push('Место: ряд X ' + r1(RX) + ' мм, ряд Z ' + r1(RZ) + ' мм');
    lines.push('Вариантов рассмотрено: ' + considered + ', отброшено правилами: ' + rejectedRules + ', не влезло: ' + rejectedFit);

    if (!best) {
        lines.push('ПОДХОДЯЩЕГО ВАРИАНТА НЕТ — объекты не размещаются.');
        return null;
    }

    lines.push('Выбран вариант (штраф ' + r1(best.total) + '):');
    for (var d = 0; d < best.details.length; d++) lines.push(best.details[d]);
    lines.push('Ряд X (от стены к мойке): ' + (best.ordX.length ? best.ordX.map(itemLabel).join(', ') : '—'));
    lines.push('Ряд Z (от стены к мойке): ' + (best.ordZ.length ? best.ordZ.map(itemLabel).join(', ') : '—'));

    return best;
}

// ================= [5] ПОСТРОЕНИЕ ОДНОГО РЯДА =================
function buildRow(rowAxis, cfg, plan, host, sinkAdded, sinkBox, inset, rowH, needStretchY, lines, placed) {
    var rowAdded = [];

    lines.push('');
    lines.push('=== РЯД ПО ' + rowAxis + ', разворот ' + cfg.rot + ' ===');

    var sb = sceneBounds();
    if (!sb) throw new Error('Габаритная рамка не определяется.');
    var limit = axMax(sb, rowAxis);
    if (inset > 0) {
        limit = limit - inset;
        lines.push('Резерв под заглушку: ' + r1(inset) + ' мм');
    }
    var cursorEnd = limit;
    var sinkEdge = axMax(sinkBox, rowAxis);
    var R = cursorEnd - sinkEdge;
    lines.push('Граница ряда: ' + r1(limit) + ', край мойки: ' + r1(sinkEdge) + ', место: ' + r1(R) + ' мм');

    if (!plan || plan.length === 0) {
        return { added: rowAdded, gap: R, gapTxt: (R >= -1 ? 'ок' : 'НАЕЗД') };
    }

    var lastStretchIdx = -1;
    for (var q = plan.length - 1; q >= 0; q--) if (plan[q].stretch) { lastStretchIdx = q; break; }

    var cursor = cursorEnd;
    for (var p = 0; p < plan.length; p++) {
        var item = plan[p];
        var isLastStretch = (p === lastStretchIdx);

        var file = null, isTable = (item.key === 'table');
        if (isTable) {
            file = findFragmentFile(pDirLow.Value, pTableName.Value, ['мойка']);
        } else if (item.key === 'dw') {
            file = findFragmentFile(pDirLow.Value, DW_FILE_CUR, ['мойка']);
        } else {
            file = findFragmentFile(pDirLow.Value, item.key === 'fridge' ? FRAG_FRIDGE :
                                             item.key === 'oven' ? FRAG_OVEN : FRAG_PENAL, ['мойка']);
        }
        if (!file) {
            lines.push('Фрагмент «' + (isTable ? pTableName.Value : item.label) + '» не найден — пропущен.');
            continue;
        }

        STRETCH_AXIS = rowAxis;
        var added = mountFragment(file, host, lines);
        rotateFragment(added, cfg.rot, lines);

        var box = measAll(added);
        var w;

        if (isTable) {
            if (needStretchY) {
                var rY = stretchRowHeight(added, rowH, lines);
                if (rY.ok) lines.push('   ' + item.label + ' по Y: ' + r1(rY.before) + ' -> ' + r1(rY.after));
            }
            if (item.stretch) {
                var target = isLastStretch ? Math.round(cursor - sinkEdge) : Math.round(item.w);
                if (isLastStretch && target < MIN_TABLE_W) {
                    lines.push('   ' + item.label + ': до мойки всего ' + r1(target) + ' мм — ставлю от курсора без растяжки');
                    isLastStretch = false;
                    target = Math.round(item.w);
                }
                var res = stretchFragment(added, target, rowAxis, lines);
                box = measAll(added);
            }
            w = axSpan(box, rowAxis);
        } else {
            // Фиксированный модуль
            if (item.key === 'penal') {
                // Пенал тянем по высоте до верха сцены
                var sb2 = sceneBounds();
                if (sb2) {
                    var targetTopY = sb2.max.y - 10;
                    var before = measAll(added);
                    if (before) {
                        var currentH = boxHeight(before);
                        var deltaY = targetTopY - before.max.y;
                        if (Math.abs(deltaY) >= 2) {
                            var newH = Math.round(currentH + deltaY);
                            if (newH >= 10) {
                                var sv = stretchVecObj(added[0], 0, 0, newH, 'X', 'Z');
                                try { Undo.RecursiveChanging(added[0]); } catch (eU) {}
                                try { added[0].ElasticResize(sv.v); } catch (e1) { try { added[0].Resize(sv.v); } catch (e2) {} }
                                try { Action.Commit(); } catch (eC) {}
                            }
                        }
                    }
                }
            } else if (needStretchY && (item.key === 'oven' || item.key === 'dw')) {
                // Кулинарный стол и посудомойка — низкой высоты ряда
                var rF = stretchRowHeight(added, rowH, lines);
                if (rF.ok) lines.push('   ' + item.label + ' по Y: ' + r1(rF.before) + ' -> ' + r1(rF.after));
            }
            box = measAll(added);
            w = axSpan(box, rowAxis);
        }

        // Позиционирование
        var targetBox = { min: {}, max: {} };
        if (isLastStretch) {
            // Последний растягиваемый стол прижимаем к мойке
            if (rowAxis === 'X') { targetBox.min.x = sinkEdge; targetBox.max.x = sinkEdge + w; }
            else { targetBox.min.z = sinkEdge; targetBox.max.z = sinkEdge + w; }
        } else {
            if (rowAxis === 'X') { targetBox.min.x = cursor - w; targetBox.max.x = cursor; }
            else { targetBox.min.z = cursor - w; targetBox.max.z = cursor; }
        }

        var newBox = placeFragment(added, targetBox, sinkBox, rowAxis, lines);
        rowAdded = rowAdded.concat(added);
        placed.push({ added: added, box: newBox, isFridge: (item.key === 'fridge'), rowAxis: rowAxis });

        lines.push(item.label + ': ширина ' + r1(w) + ', занял [' + r1(axMin(newBox, rowAxis)) + '..' + r1(axMax(newBox, rowAxis)) + ']');
        cursor = cursor - w;
    }

    var gapFinal = cursor - sinkEdge;
    var gapTxt = '';
    if (Math.abs(gapFinal) <= 2) {
        gapTxt = 'ок';
    } else if (gapFinal > 0 && gapFinal < MIN_GAP_SINK) {
        lines.push('Остаток ' + r1(gapFinal) + ' — тяну мойку');
        var okS = stretchSinkAlong(sinkAdded, sinkBox, gapFinal, rowAxis, lines);
        if (okS) {
            var nb = measAll(sinkAdded);
            if (nb) {
                sinkBox.min.x = nb.min.x; sinkBox.min.y = nb.min.y; sinkBox.min.z = nb.min.z;
                sinkBox.max.x = nb.max.x; sinkBox.max.y = nb.max.y; sinkBox.max.z = nb.max.z;
            }
            for (var qi = 0; qi < placed.length; qi++) { if (placed[qi].isSink) { placed[qi].box = sinkBox; break; } }
            gapFinal = 0;
            gapTxt = 'ок';
        } else {
            gapTxt = 'НЕДОБОР';
        }
    } else if (gapFinal > 0) {
        gapTxt = 'НЕДОБОР';
    } else {
        gapTxt = 'НАЕЗД';
    }

    return { added: rowAdded, gap: gapFinal, gapTxt: gapTxt };
}

function addPlugToRow(rowAxis, cfg, fragName, host, sinkAdded, sinkBox, lines, placed) {
    var depthAxis = (rowAxis === 'X') ? 'Z' : 'X';
    STRETCH_AXIS = rowAxis;

    lines.push('');
    lines.push('=== ЗАГЛУШКА В РЯДУ ' + rowAxis + ': «' + fragName + '» ===');

    var file = findFragmentFile(pDirPlug.Value, fragName, ['мойка']);
    if (!file) { lines.push('Заглушка не найдена.'); return; }

    // Ищем соседа
    var neighbor = null, neighborMax = -1e18;
    for (var i = 0; i < placed.length; i++) {
        var it = placed[i];
        if (it.rowAxis !== rowAxis || it.isFridge || it.isSink || it.isPlug) continue;
        var mx = axMax(it.box, rowAxis);
        if (mx > neighborMax) { neighborMax = mx; neighbor = it; }
    }

    if (!neighbor) { lines.push('Заглушка: нет соседа.'); return; }

    var nb = neighbor.box;
    var added = mountFragment(file, host, lines);
    rotateFragment(added, cfg.rot, lines);

    var box = measAll(added);
    if (!box) return;

    // Растяжка заглушки
    var targetH = Math.round(boxHeight(nb));
    var targetDep = Math.round(axSpan(nb, depthAxis) + 16);
    var curRowSpan = axSpan(box, rowAxis);
    var sv = stretchVecObj(added[0], curRowSpan, targetDep, targetH, rowAxis, depthAxis);
    try { Undo.RecursiveChanging(added[0]); } catch (eU) {}
    try { added[0].ElasticResize(sv.v); } catch (e1) { try { added[0].Resize(sv.v); } catch (e2) {} }

    box = measAll(added);

    // Позиционирование
    var targetBox = { min: {}, max: {} };
    if (rowAxis === 'X') {
        targetBox.min.x = nb.max.x;
        targetBox.max.x = nb.max.x + axSpan(box, rowAxis);
    } else {
        targetBox.min.z = nb.max.z;
        targetBox.max.z = nb.max.z + axSpan(box, rowAxis);
    }

    var newBox = placeFragment(added, targetBox, nb, rowAxis, lines);
    placed.push({ added: added, box: newBox, isFridge: false, rowAxis: rowAxis, isPlug: true });

    lines.push('Заглушка: ' + rowAxis + '[' + r1(axMin(newBox, rowAxis)) + '..' + r1(axMax(newBox, rowAxis)) + ']');
}

function numberBlocks(placed, lines) {
    var zItems = [], xItems = [], sink = null;
    for (var i = 0; i < placed.length; i++) {
        var it = placed[i];
        if (it.isFridge || it.isPlug) continue;
        if (it.isSink) { sink = it; continue; }
        if (it.rowAxis === 'Z') zItems.push(it); else xItems.push(it);
    }

    if (zItems.length === 0 && xItems.length === 0 && !sink) { lines.push('Блоков для нумерации нет.'); return; }

    var sinkZc = sink ? (sink.box.min.z + sink.box.max.z) / 2 : 0;
    var sinkXc = sink ? (sink.box.min.x + sink.box.max.x) / 2 : 0;

    var dirZ = 0;
    for (var q = 0; q < zItems.length; q++) dirZ += ((zItems[q].box.min.z + zItems[q].box.max.z) / 2 > sinkZc) ? 1 : -1;
    if (dirZ > 0) zItems.sort(function (a, b) { return (b.box.min.z + b.box.max.z) - (a.box.min.z + a.box.max.z); });
    else if (dirZ < 0) zItems.sort(function (a, b) { return (a.box.min.z + a.box.max.z) - (b.box.min.z + b.box.max.z); });

    var dirX = 0;
    for (var w2 = 0; w2 < xItems.length; w2++) dirX += ((xItems[w2].box.min.x + xItems[w2].box.max.x) / 2 > sinkXc) ? 1 : -1;
    if (dirX >= 0) xItems.sort(function (a, b) { return (b.box.min.x + b.box.max.x) - (a.box.min.x + a.box.max.x); });
    else xItems.sort(function (a, b) { return (a.box.min.x + a.box.max.x) - (b.box.min.x + b.box.max.x); });

    var items = [];
    for (var zi = 0; zi < zItems.length; zi++) items.push(zItems[zi]);
    if (sink) items.push(sink);
    for (var xi = 0; xi < xItems.length; xi++) items.push(xItems[xi]);

    var renamed = 0, failed = 0;
    for (var n = 0; n < items.length; n++) {
        if (!items[n].added || items[n].added.length === 0) { failed++; continue; }
        var target = items[n].added[0];
        var clean = stripNum(nmOf(target));
        var newName = pad2(n + 1) + '.' + clean;
        var ok = false;
        try {
            Undo.RecursiveChanging(target);
            target.Name = newName;
            ok = true;
        } catch (e1) {}
        if (ok) { renamed++; lines.push('нумерация: "' + newName + '"'); }
        else { failed++; }
    }

    lines.push('Нумерация: переименовано ' + renamed + (failed ? ', не удалось: ' + failed : ''));
}

// ================= [6] КНОПКИ =================
pBtnCheck.OnClick = function () {
    var lines = [];
    var okLow  = checkFolder(pDirLow.Value,  'Гола низ',  lines);
    var okHigh = checkFolder(pDirHigh.Value, 'Гола верх', lines);
    var okPlug = checkFolder(pDirPlug.Value, 'Заглушка',  lines);
    if (okLow && okHigh && okPlug) lines.push('Все пути на месте.');
    alert(lines.join('\n'));
};

pBtnRun.OnClick = function () {
    Action.AsyncExec(function () {
        var host = null;
        try {
            var lines = [];
            var cornerRight = B(pCornerRight);
            var cfg = ROW_CFG;
            var placed = [];

            var insetPR = B(pPlugPR) ? Bnum(pPlugThickness) : 0;
            var insetLV = B(pPlugLV) ? Bnum(pPlugThickness) : 0;
            var rowH = Hnum(pRowHeight);
            var needStretchY = Math.abs(rowH - DEFAULT_ROW_H) > 2;

            lines.push('Высота ряда: ' + r1(rowH) + ' мм');

            // Хост-панель
            host = createHostPanel();
            lines.push('Хост-панель создана');

            // --- Посудомойка: ширина и файл ---
            var dwWidth = parseInt('' + pDwWidth.Value, 10);
            if (isNaN(dwWidth) || (dwWidth !== 450 && dwWidth !== 600)) dwWidth = 450;
            DW_W_CUR = dwWidth;
            DW_FILE_CUR = (dwWidth === 600) ? DW_FILE_600 : DW_FILE_450;

            // --- Мойка ---
            var fragName = cornerRight ? FRAG_RIGHT : FRAG_LEFT;
            var rotAngle = 180;

            var sinkFile = findFragmentFile(pDirLow.Value, fragName, []);
            if (!sinkFile) throw new Error('Мойка «' + fragName + '» не найдена');

            var sinkAdded = mountFragment(sinkFile, host, lines);
            rotateFragment(sinkAdded, rotAngle, lines);

            var sinkBox = measAll(sinkAdded);
            if (!sinkBox) throw new Error('Не удалось измерить мойку');

            if (needStretchY) {
                var rSinkY = stretchRowHeight(sinkAdded, rowH, lines);
                if (rSinkY.ok) lines.push('Мойка по Y: ' + r1(rSinkY.before) + ' -> ' + r1(rSinkY.after));
                sinkBox = measAll(sinkAdded) || sinkBox;
            }

            // Сдвиг мойки в (0,0,0)
            var dx = 0 - sinkBox.min.x;
            var dy = 0 - sinkBox.min.y;
            var dz = 0 - sinkBox.min.z;
            shiftAll(sinkAdded, dx, dy, dz);
            Action.Commit();

            sinkBox = measAll(sinkAdded);
            lines.push('Мойка: X[' + r1(sinkBox.min.x) + '..' + r1(sinkBox.max.x) + '] Y[' + r1(sinkBox.min.y) + '..' + r1(sinkBox.max.y) + '] Z[' + r1(sinkBox.min.z) + '..' + r1(sinkBox.max.z) + ']');
            placed.push({ added: sinkAdded, box: sinkBox, isFridge: false, isSink: true });

            // --- Место в рядах ---
            var sb = sceneBounds();
            if (!sb) throw new Error('Габаритная рамка не определяется.');
            var limitX = sb.max.x - insetPR;
            var limitZ = sb.max.z - insetLV;
            var RX = limitX - axMax(sinkBox, 'X');
            var RZ = limitZ - axMax(sinkBox, 'Z');

            // --- Список объектов (с проверкой файлов) ---
            var keys = [];
            function tryKey(key, fragFile) {
                var f = (key === 'dw') ? findFragmentFile(pDirLow.Value, DW_FILE_CUR, []) : findFragmentFile(pDirLow.Value, fragFile, []);
                if (!f) { lines.push('Фрагмент «' + itemLabel(key) + '» не найден — объект исключён из расстановки.'); return; }
                keys.push(key);
            }
            if (B(pFridge)) tryKey('fridge', FRAG_FRIDGE);
            if (B(pOven))   tryKey('oven', FRAG_OVEN);
            if (B(pPenal))  tryKey('penal', FRAG_PENAL);
            if (B(pDw))     tryKey('dw', DW_FILE_CUR);

            // --- Решение ---
            var dwSide = '' + pDwSide.Value;
            var best = solveLayout(keys, RX, RZ, dwSide, lines);

            if (!best) {
                alert(lines.join('\n'));
                throw new Error('Умная расстановка не нашла варианта: смотрите отчёт выше.');
            }

            // --- Сборка ---
            var rowX = buildRow('X', cfg.X, best.rowX.plan, host, sinkAdded, sinkBox, insetPR, rowH, needStretchY, lines, placed);
            if (B(pPlugPR) && normPath(pDirPlug.Value)) addPlugToRow('X', cfg.X, PLUG_PR_NAME, host, sinkAdded, sinkBox, lines, placed);

            var rowZ = buildRow('Z', cfg.Z, best.rowZ.plan, host, sinkAdded, sinkBox, insetLV, rowH, needStretchY, lines, placed);
            if (B(pPlugLV) && normPath(pDirPlug.Value)) addPlugToRow('Z', cfg.Z, PLUG_LV_NAME, host, sinkAdded, sinkBox, lines, placed);

            lines.push('');
            lines.push('=== НУМЕРАЦИЯ ===');
            numberBlocks(placed, lines);

            lines.push('');
            lines.push('=== СВОДКА ===');
            lines.push('Ряд X: ' + r1(rowX.gap) + ' мм (' + rowX.gapTxt + ')');
            lines.push('Ряд Z: ' + r1(rowZ.gap) + ' мм (' + rowZ.gapTxt + ')');

            alert(lines.join('\n'));

        } catch (err) {
            try { alert('Ошибка: ' + (err && err.message ? err.message : err)); } catch (eA) {}
        } finally {
            if (host) deleteHostPanel();
            try { Action.Finish(); } catch (e) { try { Action.Cancel(); } catch (e2) {} }
        }
    });
};

// ================= [7] ЗАПУСК =================
try { Action.Properties.Load(FILE_OPTIONS); } catch (e) {}
try { Action.OnFinish = function () { try { Action.Properties.Save(FILE_OPTIONS); } catch (e2) {} }; } catch (e) {}
Action.Continue();
