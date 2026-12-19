/*
 * ReDune's live link to the running game (the Game tab): read and write the
 * DOS program's memory from inside the emulator's worker. vite.config.ts
 * appends this file to the emulator's worker script (wdosbox.js), where
 * DOSBox's memory is the wasm heap, `self.Module.HEAPU8`.
 *
 * The game's data segment is found by a table it always holds, the sprite
 * shrink divisors at DS:0x2774 (00 01 20 01 … 80 02, read by draw_sprite
 * @0xC271), and only where it lies in DOS conventional memory: below it, on
 * the same 16-byte grid, must be DOS address 0 (the BIOS data area says
 * 640 KB at 0x413 and the interrupt table points into the BIOS). That rules
 * out the copy in the EXE file, which sits in the emulator's file system.
 *
 * Messages (page → worker), all with `redune: "mem"` and an `id`:
 *   { op: "find" }                      → { ok, ds: segment }
 *   { op: "read", ranges: [[off, n]…] } → { ok, data: [ArrayBuffer…] } (off from DS:0)
 *   { op: "write", off, bytes }         → { ok }
 * A read or write after the program has gone (the table moved) answers
 * { ok: false, lost: true }; "find" again. Replies carry no `name`, so the
 * emulator's own message handler ignores them. At start the worker says
 * { redune: "hello" } so the page knows which worker is the emulator.
 */
(function () {
  if (typeof importScripts !== "function") return;
  var SIG = [0x00, 0x01, 0x20, 0x01, 0x40, 0x01, 0x60, 0x01, 0x80, 0x01, 0xc0, 0x01, 0x00, 0x02, 0x80, 0x02];
  var SIG_AT = 0x2774;
  /** where DS:0 and DOS address 0 are in the heap */
  var dsAt = -1;
  var dosAt = -1;

  function heap() {
    var m = self.Module;
    return m && m.HEAPU8 ? m.HEAPU8 : null;
  }
  function sigAt(h, p) {
    if (p < 0 || p + 16 > h.length) return false;
    for (var i = 0; i < 16; i++) if (h[p + i] !== SIG[i]) return false;
    return true;
  }
  function isDosStart(h, p) {
    if (p < 0 || p + 0x500 > h.length) return false;
    if ((h[p + 0x413] | (h[p + 0x414] << 8)) !== 640) return false;
    var bios = 0;
    for (var v = 0; v < 32; v++) {
      var seg = h[p + v * 4 + 2] | (h[p + v * 4 + 3] << 8);
      if (seg >= 0xc000) bios++;
    }
    return bios >= 8;
  }
  /** DOS address 0 under a data segment found at heap offset `ds`, or -1. */
  function dosUnder(h, ds) {
    if (dosAt >= 0 && ds >= dosAt && ds < dosAt + 0xa0000 && (ds - dosAt) % 16 === 0 && isDosStart(h, dosAt)) return dosAt;
    for (var seg = 0; seg < 0xa000; seg++) {
      var p = ds - seg * 16;
      if (p < 0) break;
      if (isDosStart(h, p)) return p;
    }
    return -1;
  }
  function find() {
    var h = heap();
    if (!h) return { ok: false, reason: "the emulator isn't running" };
    if (dsAt >= 0 && sigAt(h, dsAt + SIG_AT)) return { ok: true, ds: (dsAt - dosAt) / 16 };
    dsAt = -1;
    // 0xC0 is the table's rarest byte (offset 10): let indexOf jump between them.
    var i = h.indexOf(0xc0, SIG_AT + 10);
    while (i >= 0) {
      var start = i - 10;
      if (sigAt(h, start)) {
        var ds = start - SIG_AT;
        var dos = dosUnder(h, ds);
        if (dos >= 0) {
          dsAt = ds;
          dosAt = dos;
          return { ok: true, ds: (ds - dos) / 16 };
        }
      }
      i = h.indexOf(0xc0, i + 1);
    }
    return { ok: false, reason: "the game isn't in memory (yet)" };
  }
  function live(h) {
    return h && dsAt >= 0 && sigAt(h, dsAt + SIG_AT);
  }

  // A capture listener runs before the emulator's own `onmessage` (at the
  // target, capture listeners come first), so ours can stop it from logging
  // "Unknown client message" for each of them.
  self.addEventListener(
    "message",
    function (e) {
      var d = e.data;
      if (!d || d.redune !== "mem") return;
      e.stopImmediatePropagation();
      answer(d);
    },
    true,
  );
  function answer(d) {
    var h = heap();
    if (d.op === "find") {
      var r = find();
      r.redune = "mem";
      r.id = d.id;
      postMessage(r);
      return;
    }
    if (!live(h)) {
      postMessage({ redune: "mem", id: d.id, ok: false, lost: true });
      return;
    }
    if (d.op === "read") {
      var out = [];
      for (var k = 0; k < d.ranges.length; k++) {
        var off = d.ranges[k][0];
        var n = d.ranges[k][1];
        out.push(h.slice(dsAt + off, dsAt + off + n).buffer);
      }
      postMessage({ redune: "mem", id: d.id, ok: true, data: out }, out);
      return;
    }
    if (d.op === "write") {
      h.set(new Uint8Array(d.bytes), dsAt + d.off);
      postMessage({ redune: "mem", id: d.id, ok: true });
    }
  }
  postMessage({ redune: "hello" });
})();
