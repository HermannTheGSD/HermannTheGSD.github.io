// Encoding runs off the UI thread. Input channels are transferred to this worker.
self.onmessage = ({ data: { format, left, right, rate } }) => {
  try {
    const pcm = (x) =>
      Math.round(Math.max(-1, Math.min(1, x)) * (x < 0 ? 32768 : 32767));
    let result;
    if (format === "wav") {
      const buf = new ArrayBuffer(44 + left.length * 4),
        d = new DataView(buf);
      let at = 0;
      const word = (s) => {
        for (const ch of s) d.setUint8(at++, ch.charCodeAt(0));
      };
      const u32 = (v) => {
          d.setUint32(at, v, true);
          at += 4;
        },
        u16 = (v) => {
          d.setUint16(at, v, true);
          at += 2;
        };
      word("RIFF");
      u32(buf.byteLength - 8);
      word("WAVEfmt ");
      u32(16);
      u16(1);
      u16(2);
      u32(rate);
      u32(rate * 4);
      u16(4);
      u16(16);
      word("data");
      u32(left.length * 4);
      for (let i = 0; i < left.length; i++) {
        u16(pcm(left[i]));
        u16(pcm(right[i]));
      }
      result = new Blob([buf], { type: "audio/wav" });
    } else {
      importScripts("./vendor/lame.min.js");
      const enc = new lamejs.Mp3Encoder(2, rate, 192),
        parts = [];
      for (let i = 0; i < left.length; i += 1152) {
        const l = Int16Array.from(left.subarray(i, i + 1152), pcm),
          r = Int16Array.from(right.subarray(i, i + 1152), pcm);
        const bytes = enc.encodeBuffer(l, r);
        if (bytes.length) parts.push(bytes);
      }
      parts.push(enc.flush());
      result = new Blob(parts, { type: "audio/mpeg" });
    }
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
