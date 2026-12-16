// Keep compressed clips in this signed-in page only. Resume audio on the user's tap.
const TeacherVoice = (() => {
  const clips = new Map();
  let current;

  function stop() {
    const job = current;
    if (!job) return;
    current = null;
    clearTimeout(job.timer);
    job.controller.abort();
    if (job.source) {
      job.source.onended = null;
      job.source.stop();
    }
    if (job.speech) speechSynthesis.cancel();
    job.resolve(false);
  }

  function reset() {
    stop();
    clips.clear();
  }

  async function clip(job, text, profile) {
    const key = profile + '\n' + text;
    if (clips.has(key)) return clips.get(key);
    const response = await fetch('/api/account/teacher-voice', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: job.controller.signal,
      headers: {'Content-Type': 'application/json', 'X-Go-Profile': profile},
      body: JSON.stringify({text})
    });
    if (!response.ok || response.headers.get('Content-Type') !== 'audio/mpeg') throw new Error('voice');
    const data = await response.arrayBuffer();
    if (current === job) {
      if (clips.size >= 12) clips.delete(clips.keys().next().value);
      clips.set(key, data);
    }
    return data;
  }

  async function play(job, text, profile, started, finish) {
    if (!profile) {
      const speech = job.speech = new SpeechSynthesisUtterance(text);
      speech.lang = 'zh-CN';
      speech.rate = 0.92;
      speech.onstart = () => started(text.length * 480 + 6000);
      speech.onend = () => finish(true);
      speech.onerror = () => finish(false);
      speechSynthesis.speak(speech);
      return;
    }
    const audio = unlockAudio(true);
    await audio.resume();
    if (current !== job) return;
    const bytes = await clip(job, text, profile);
    if (current !== job) return;
    const buffer = await audio.decodeAudioData(bytes.slice(0));
    if (current !== job) return;
    const source = job.source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.onended = () => finish(true);
    source.start();
    started(buffer.duration * 1000 + 2500);
  }

  function speak(text, profile, onStart) {
    stop();
    return new Promise((resolve, reject) => {
      const job = current = {controller: new AbortController(), resolve};
      function finish(ok) {
        if (current !== job) return;
        if (!ok) {
          reject(new Error('voice'));
          stop();
          return;
        }
        current = null;
        clearTimeout(job.timer);
        resolve(true);
      }
      function started(timeout) {
        if (current !== job) return;
        clearTimeout(job.timer);
        job.timer = setTimeout(() => finish(false), timeout);
        onStart();
      }
      job.timer = setTimeout(() => finish(false), 13000);
      play(job, text, profile, started, finish).catch(() => finish(false));
    });
  }

  return {speak, stop, reset};
})();
