(function () {
    "use strict";

    var $ = function (id) { return document.getElementById(id); };
    var MAX_MIN = 45;            // batas durasi (menit) agar memori laptop tidak habis
    var file = null, outBlob = null, outUrl = "", outName = "";

    var drop = $("cv-drop"), input = $("cv-file"), info = $("cv-info"), go = $("cv-go");
    var kbps = $("cv-kbps"), barWrap = $("cv-barwrap"), bar = $("cv-bar"), pct = $("cv-pct");
    var result = $("cv-result"), player = $("cv-player"), dl = $("cv-dl"), send = $("cv-send");
    var statusEl = $("cv-status");

    function say(msg, bad) {
        statusEl.textContent = msg;
        statusEl.classList.toggle("is-bad", !!bad);
    }
    function baseName(n) { return String(n).replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "") || "audio"; }
    function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
    function clock(s) { s = Math.round(s); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }

    function resetResult() {
        result.hidden = true;
        if (outUrl) URL.revokeObjectURL(outUrl);
        outUrl = ""; outBlob = null;
        player.removeAttribute("src");
    }

    function setProgress(p) {
        var v = Math.max(0, Math.min(100, Math.round(p)));
        bar.style.width = v + "%";
        pct.textContent = v + "%";
    }

    /* ---------- pilih file ---------- */
    function pick(f) {
        if (!f) return;
        if (!(f.type.indexOf("video/") === 0 || f.type.indexOf("audio/") === 0 || /\.(mp4|m4v|mov|webm|mkv|m4a)$/i.test(f.name))) {
            say("File \"" + f.name + "\" bukan video atau audio.", true);
            return;
        }
        file = f;
        resetResult();
        barWrap.hidden = true;
        info.textContent = f.name + " (" + size(f.size) + ")";
        go.disabled = false;
        say("Siap dikonversi. Durasi dicek saat proses dimulai.");

        // baca durasi dari metadata
        var v = document.createElement("video");
        v.preload = "metadata";
        var u = URL.createObjectURL(f);
        v.onloadedmetadata = function () {
            if (isFinite(v.duration)) info.textContent = f.name + " (" + size(f.size) + ", " + clock(v.duration) + ")";
            URL.revokeObjectURL(u);
        };
        v.onerror = function () { URL.revokeObjectURL(u); };
        v.src = u;
    }

    input.addEventListener("change", function () { pick(input.files && input.files[0]); });
    drop.addEventListener("click", function () { input.click(); });
    drop.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
    });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("is-drop"); });
    drop.addEventListener("dragleave", function () { drop.classList.remove("is-drop"); });
    drop.addEventListener("drop", function (e) {
        e.preventDefault();
        drop.classList.remove("is-drop");
        pick(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
    });

    /* ---------- konversi ---------- */
    function decode(ctx, buf) {
        return new Promise(function (ok, fail) {
            var p = ctx.decodeAudioData(buf, ok, fail);
            if (p && p.then) p.then(ok, fail);
        });
    }

    function toInt16(f32, from, to) {
        var out = new Int16Array(to - from);
        for (var i = from, j = 0; i < to; i++, j++) {
            var s = Math.max(-1, Math.min(1, f32[i]));
            out[j] = s < 0 ? s * 32768 : s * 32767;
        }
        return out;
    }

    function encode(audio, rate, done) {
        var ch = Math.min(2, audio.numberOfChannels);
        var enc = new lamejs.Mp3Encoder(ch, audio.sampleRate, rate);
        var L = audio.getChannelData(0);
        var R = ch > 1 ? audio.getChannelData(1) : null;
        var total = L.length, block = 1152, pos = 0, parts = [];

        function step() {
            var t0 = Date.now();
            while (pos < total && Date.now() - t0 < 30) {
                var end = Math.min(pos + block * 20, total);
                var l = toInt16(L, pos, end);
                var chunk = R ? enc.encodeBuffer(l, toInt16(R, pos, end)) : enc.encodeBuffer(l);
                if (chunk.length) parts.push(new Int8Array(chunk));
                pos = end;
            }
            setProgress(30 + (pos / total) * 70);
            if (pos < total) { setTimeout(step, 0); return; }
            var tail = enc.flush();
            if (tail.length) parts.push(new Int8Array(tail));
            done(new Blob(parts, { type: "audio/mpeg" }));
        }
        step();
    }

    go.addEventListener("click", function () {
        if (!file) return;
        if (typeof lamejs === "undefined") {
            say("Pustaka MP3 gagal dimuat. Cek koneksi internet lalu muat ulang halaman.", true);
            return;
        }
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { say("Browser ini tidak mendukung konversi. Pakai Chrome atau Edge.", true); return; }

        go.disabled = true;
        resetResult();
        barWrap.hidden = false;
        setProgress(2);
        say("Membaca file...");

        file.arrayBuffer().then(function (buf) {
            setProgress(10);
            say("Mengambil audio dari video...");
            var ctx = new AC();
            return decode(ctx, buf).then(function (audio) {
                if (ctx.close) ctx.close();
                return audio;
            });
        }).then(function (audio) {
            if (audio.duration > MAX_MIN * 60) {
                throw new Error("long");
            }
            setProgress(30);
            say("Mengubah ke MP3...");
            encode(audio, parseInt(kbps.value, 10), function (blob) {
                outBlob = blob;
                outName = baseName(file.name) + ".mp3";
                outUrl = URL.createObjectURL(blob);
                player.src = outUrl;
                dl.href = outUrl;
                dl.download = outName;
                $("cv-out").textContent = outName + " (" + size(blob.size) + ")";
                result.hidden = false;
                setProgress(100);
                say("Selesai.");
                go.disabled = false;
            });
        }).catch(function (err) {
            go.disabled = false;
            barWrap.hidden = true;
            if (err && err.message === "long") say("Durasi lebih dari " + MAX_MIN + " menit. Potong videonya dulu.", true);
            else say("Gagal membaca audio. Pastikan file berisi suara (contoh: MP4 dengan AAC) dan coba Chrome atau Edge.", true);
        });
    });

    /* ---------- kirim ke soundboard ---------- */
    send.addEventListener("click", function () {
        if (!outBlob || !window.KenwaySoundboard) return;
        var i = window.KenwaySoundboard.addToFirstEmpty(baseName(outName), outBlob);
        if (i < 0) say("Semua slot soundboard penuh. Hapus satu slot dulu.", true);
        else say("Dimasukkan ke slot " + "1234567890QWERT".charAt(i) + " di Soundboard.");
    });
})();
