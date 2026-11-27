// One table, one optional bell. Announce public changes from the host's device.
(() => {
  let context, enabled = false, lastWindow = '';
  const speeches = new Set(['speech', 'campaign', 'pkSpeech']);
  const ballots = new Set(['election', 'exile', 'onVote']);
  function chime(pitch) {
    if (!enabled || context?.state !== 'running') return;
    const start = context.currentTime;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(0.15, start + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.30);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.31);
    tone.onended = () => { tone.disconnect(); volume.disconnect(); };
  }
  window.moonBell = {
    get enabled() { return enabled; },
    async toggle() {
      if (enabled) { enabled = false; return false; }
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      try {
        context ??= new Audio();
        await context.resume();
        enabled = context.state === 'running';
        chime(784);
      } catch { enabled = false; }
      return enabled;
    },
    update(v) {
      const key = v.code + '/' + v.phaseId;
      if (lastWindow === key) return;
      const hadWindow = Boolean(lastWindow);
      lastWindow = key;
      if (!v.me.isHost || !hadWindow) return;
      if (speeches.has(v.phase)) chime(784);
      if (ballots.has(v.phase)) chime(523);
    }
  };
})();
