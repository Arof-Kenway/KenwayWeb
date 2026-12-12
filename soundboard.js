(function () {
    "use strict";

    var $ = function (id) { return document.getElementById(id); };
    var N = 15;
    var KEYS = "1234567890qwert".split("");
    var AUDIO_EXT = /\.(mp3|ogg|oga|opus|wav|m4a|aac|flac|weba)$/i;
    var slots = [];
    var outId = "default";
    var db = null;

    var grid = $("sb-grid"), outSel = $("sb-out"), statusEl = $("sb-status");
    var volEl = $("sb-vol"), monEl = $("sb-mon"), fileInput = $("sb-file");
    var pickIndex = -1;

    function say(msg) { statusEl.textContent = msg; }
    function cleanName(n) { return String(n).replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim(); }
    function vol() { return Math.max(0, Math.min(1, volEl.value / 100)); }
    function canSink() { return typeof Audio !== "undefined" && "setSinkId" in Audio.prototype; }

    /* ---------- penyimpanan di browser (IndexedDB) ---------- */
    function openDb(cb) {
        try {
            var req = indexedDB.open("kenway-soundboard", 1);
            req.onupgradeneeded = function () { req.result.createObjectStore("slots"); };
            req.onsuccess = function () { db = req.result; cb(); };
            req.onerror = function () { cb(); };
        } catch (e) { cb(); }
    }
    function dbPut(i, name, blob) {
        if (!db) return;
        try { db.transaction("slots", "readwrite").objectStore("slots").put({ name: name, blob: blob }, i); } catch (e) {}
    }
    function dbDel(i) {
        if (!db) return;
        try { db.transaction("slots", "readwrite").objectStore("slots").delete(i); } catch (e) {}
    }
    function dbLoad(cb) {
        if (!db) { cb(); return; }
        try {
            var store = db.transaction("slots", "readonly").objectStore("slots");
            var req = store.openCursor();
            req.onsuccess = function () {
                var cur = req.result;
                if (cur) { setSound(cur.key, cur.value.name, cur.value.blob, true); cur.continue(); }
                else cb();
            };
            req.onerror = function () { cb(); };
        } catch (e) { cb(); }
    }

    /* ---------- slot ---------- */
    function buildSlots() {
        grid.innerHTML = "";
        for (var i = 0; i < N; i++) {
            var s = { name: "", url: "", main: null, mon: null, el: null };
            var box = document.createElement("div");
            box.className = "sbslot";
            box.innerHTML =
                '<button type="button" class="sbslot__play">' +
                '<span class="sbslot__key"></span><span class="sbslot__name"></span></button>' +
                '<div class="sbslot__tools">' +
                '<button type="button" class="sbslot__mini" data-act="pick">Pilih file</button>' +
                '<button type="button" class="sbslot__mini" data-act="clear">Hapus</button></div>';
            box.querySelector(".sbslot__key").textContent = KEYS[i].toUpperCase();
            s.el = box;
            slots.push(s);
            grid.appendChild(box);
            wireSlot(i);
            render(i);
        }
    }

    function wireSlot(i) {
        var s = slots[i], box = s.el;
        box.querySelector(".sbslot__play").addEventListener("click", function () {
            if (s.url) play(i); else openPicker(i);
        });
        box.querySelector('[data-act="pick"]').addEventListener("click", function () { openPicker(i); });
        box.querySelector('[data-act="clear"]').addEventListener("click", function () { clearSound(i); });
        box.addEventListener("dragover", function (e) { e.preventDefault(); box.classList.add("is-drop"); });
        box.addEventListener("dragleave", function () { box.classList.remove("is-drop"); });
        box.addEventListener("drop", function (e) {
            e.preventDefault();
            box.classList.remove("is-drop");
            var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) loadFile(i, f);
        });
    }

    function render(i) {
        var s = slots[i];
        s.el.classList.toggle("is-filled", !!s.url);
        s.el.querySelector(".sbslot__name").textContent = s.url ? s.name : "Kosong";
        s.el.querySelector('[data-act="pick"]').textContent = s.url ? "Ganti" : "Pilih file";
        s.el.querySelector('[data-act="clear"]').disabled = !s.url;
    }

    function openPicker(i) { pickIndex = i; fileInput.value = ""; fileInput.click(); }

    fileInput.addEventListener("change", function () {
        var f = fileInput.files && fileInput.files[0];
        if (f && pickIndex >= 0) loadFile(pickIndex, f);
    });

    function loadFile(i, file) {
        if (!(file.type.indexOf("audio/") === 0 || AUDIO_EXT.test(file.name))) {
            say("File \"" + file.name + "\" bukan file audio.");
            return;
        }
        setSound(i, cleanName(file.name), file, false);
    }

    function setSound(i, name, blob, fromDb) {
        var s = slots[i];
        if (!s) return;
        stopSlot(i);
        if (s.url) URL.revokeObjectURL(s.url);
        s.name = name;
        s.url = URL.createObjectURL(blob);
        s.main = new Audio(s.url);
        s.mon = new Audio(s.url);
        s.main.preload = s.mon.preload = "auto";
        s.main.addEventListener("ended", function () { s.el.classList.remove("is-playing"); });
        s.main.addEventListener("pause", function () { s.el.classList.remove("is-playing"); });
        sinkOne(s.main);
        if (!fromDb) { dbPut(i, name, blob); say("Slot " + KEYS[i].toUpperCase() + " diisi: " + name); }
        render(i);
    }

    function clearSound(i) {
        var s = slots[i];
        stopSlot(i);
        if (s.url) URL.revokeObjectURL(s.url);
        s.url = ""; s.name = ""; s.main = null; s.mon = null;
        dbDel(i);
        render(i);
    }

    /* ---------- pemutaran ---------- */
    function stopSlot(i) {
        var s = slots[i];
        [s.main, s.mon].forEach(function (a) {
            if (a) { a.pause(); try { a.currentTime = 0; } catch (e) {} }
        });
        s.el.classList.remove("is-playing");
    }

    function play(i) {
        var s = slots[i];
        if (!s.main) return;
        stopSlot(i);
        s.main.volume = vol();
        var p = s.main.play();
        if (p && p.catch) p.catch(function () { say("Gagal memutar. Cek perangkat output."); });
        s.el.classList.add("is-playing");
        if (monEl.checked) {
            s.mon.volume = vol();
            var q = s.mon.play();
            if (q && q.catch) q.catch(function () {});
        }
    }

    function stopAll() { for (var i = 0; i < N; i++) stopSlot(i); }
    $("sb-stop").addEventListener("click", stopAll);

    volEl.addEventListener("input", function () {
        $("sb-vol-val").textContent = volEl.value + "%";
        slots.forEach(function (s) { if (s.main) s.main.volume = vol(); if (s.mon) s.mon.volume = vol(); });
    });

    /* ---------- perangkat output ---------- */
    function sinkOne(a) {
        if (!canSink() || !a) return;
        a.setSinkId(outId).catch(function () { say("Perangkat output tidak bisa dipakai. Pilih yang lain."); });
    }
    function sinkAll() { slots.forEach(function (s) { sinkOne(s.main); }); }

    function fillDevices(devs) {
        var keep = outId;
        outSel.innerHTML = "";
        var d0 = document.createElement("option");
        d0.value = "default"; d0.textContent = "Bawaan sistem (speaker)";
        outSel.appendChild(d0);
        var cable = "";
        devs.forEach(function (d) {
            if (d.kind !== "audiooutput" || d.deviceId === "default" || d.deviceId === "communications") return;
            var o = document.createElement("option");
            o.value = d.deviceId;
            o.textContent = d.label || ("Perangkat " + (outSel.options.length));
            outSel.appendChild(o);
            if (/cable input/i.test(d.label || "") && !cable) cable = d.deviceId;
        });
        outSel.value = keep;
        if (outSel.value !== keep) outSel.value = "default";
        if (cable && outId === "default") {
            outSel.value = cable;
            outId = cable;
            sinkAll();
            say("CABLE Input ditemukan dan dipilih. Di Discord, pilih CABLE Output sebagai mikrofon.");
        } else if (!cable) {
            say("CABLE Input tidak terdeteksi. Pastikan VB-Cable sudah terpasang dan laptop sudah di-restart.");
        }
    }

    function scanDevices() {
        if (!canSink()) { say("Browser ini tidak mendukung pilihan output. Pakai Chrome atau Edge di laptop."); return; }
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { say("Daftar perangkat tidak tersedia."); return; }
        function list() { navigator.mediaDevices.enumerateDevices().then(fillDevices); }
        // izin mikrofon hanya diperlukan agar nama perangkat tampil; tidak ada suara yang direkam
        if (navigator.mediaDevices.getUserMedia) {
            navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) {
                st.getTracks().forEach(function (t) { t.stop(); });
                list();
            }, list);
        } else list();
    }
    $("sb-scan").addEventListener("click", scanDevices);

    outSel.addEventListener("change", function () { outId = outSel.value; sinkAll(); say("Output diganti."); });

    /* ---------- hotkey ---------- */
    document.addEventListener("keydown", function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        var t = e.target && e.target.tagName;
        if (t === "INPUT" || t === "SELECT" || t === "TEXTAREA") return;
        if (!$("mod-sound").classList.contains("is-active")) return;
        if (e.key === "Escape") { stopAll(); return; }
        var i = KEYS.indexOf(String(e.key).toLowerCase());
        if (i >= 0 && slots[i].url) { e.preventDefault(); play(i); }
    });

    /* ---------- dipakai halaman Konverter ---------- */
    window.KenwaySoundboard = {
        addToFirstEmpty: function (name, blob) {
            for (var i = 0; i < N; i++) {
                if (!slots[i].url) { setSound(i, name, blob, false); return i; }
            }
            return -1;
        }
    };

    /* ---------- mulai ---------- */
    if (!canSink()) { outSel.disabled = true; $("sb-scan").disabled = true; }
    buildSlots();
    openDb(function () {
        dbLoad(function () {
            var any = slots.some(function (s) { return !!s.url; });
            say(any ? "Suara tersimpan dimuat dari browser ini." : "Pilih file audio untuk tiap slot, atau seret file ke slot.");
        });
    });
})();
