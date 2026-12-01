// Stereo Schroeder–Moorer room. Early taps give localisation, two all-pass
// diffusers decorrelate each side, eight damped recirculating lines build the tail.
export function roomNetwork(c, input, output, own, gain, set) {
  const pre = own(c.createDelay(0.3)),
    split = own(c.createChannelSplitter(2)),
    merge = own(c.createChannelMerger(2));
  const entry = gain(1);
  entry.channelCount = 2;
  entry.channelCountMode = "explicit";
  input.connect(entry).connect(pre).connect(split);
  merge.connect(output);
  function diffuse(source, seconds, feedback) {
    const sink = gain(1),
      sum = gain(1),
      d = own(c.createDelay(0.06));
    d.delayTime.value = seconds;
    source.connect(sum).connect(d);
    d.connect(gain(feedback)).connect(sum);
    // H(z) = (z^-N - g) / (1 - g*z^-N)
    sum.connect(gain(-feedback)).connect(sink);
    d.connect(sink);
    return sink;
  }
  const feeds = [0, 1].map((side) => {
    const feed = gain(1);
    split.connect(feed, side);
    split.connect(gain(0.23), 1 - side).connect(feed);
    return diffuse(
      diffuse(feed, side ? 0.0047 : 0.0037, 0.62),
      side ? 0.0091 : 0.0073,
      0.53,
    );
  });
  const times = [
    0.0297, 0.0319, 0.0361, 0.0397, 0.0427, 0.0451, 0.0503, 0.0547,
  ];
  const lines = times.map((time, i) => {
    const d = own(c.createDelay(0.15)),
      lp = own(c.createBiquadFilter()),
      fb = gain(0.5);
    lp.type = "lowpass";
    lp.Q.value = -7;
    feeds[i % 2].connect(d);
    d.connect(lp).connect(fb).connect(d);
    lp.connect(gain(i % 4 < 2 ? 0.21 : -0.21)).connect(merge, 0, i % 2);
    return { d, lp, fb, time };
  });
  const early = [0.0071, 0.0113, 0.0169, 0.0227, 0.0289, 0.0353].map(
    (time, i) => {
      const d = own(c.createDelay(0.1));
      split.connect(d, i % 2);
      d.connect(gain(((i % 3 === 0 ? -1 : 1) * 0.32) / (1 + i * 0.36))).connect(
        merge,
        0,
        (i >> 1) % 2,
      );
      return { d, time };
    },
  );
  return (v) => {
    const decay = v.decay ?? 2.1,
      damping = v.damping ?? 0.55,
      size = 0.65 + 0.85 * (v.size ?? 0.55);
    set(pre.delayTime, (v.predelay ?? 15) / 1000);
    lines.forEach(({ d, lp, fb, time }) => {
      const seconds = time * size;
      set(d.delayTime, seconds);
      set(
        lp.frequency,
        Math.min(c.sampleRate * 0.45, 17000 * Math.pow(0.065, damping)),
      );
      set(fb.gain, Math.pow(0.001, seconds / decay));
    });
    early.forEach(({ d, time }) => set(d.delayTime, time * size));
  };
}
