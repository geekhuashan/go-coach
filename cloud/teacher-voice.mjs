const numbers = ['零','一','二','三','四','五','六','七','八','九','十'];

export function spokenText(text) {
  return text.trim().replace(/[△▲↓]/g, '').replace(/\s*·\s*/g, '，')
    .replace(/\b([A-HJ-T])(1[0-9]|[1-9])\b/g, (_, column, row) => {
      const n = Number(row);
      return column + ' ' + (n > 10 ? '十' + numbers[n - 10] : numbers[n]);
    });
}

function unavailable(code) {
  return Response.json({error: '老师的声音暂时不可用。', code}, {
    status: 503, headers: {'Cache-Control': 'private, no-store'}
  });
}

export async function teacherAudio(key, text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch('https://api.minimaxi.com/v1/t2a_v2', {
      method: 'POST', redirect: 'manual', signal: controller.signal,
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
      body: JSON.stringify({
        model: 'speech-2.8-hd', text: spokenText(text), stream: false, output_format: 'hex',
        voice_setting: {voice_id: 'Chinese (Mandarin)_Warm_Girl', speed: 0.95},
        audio_setting: {format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 1}
      })
    });
    if (!response.ok) return unavailable('http_' + response.status);
    const result = await response.json().catch(() => null);
    const code = result?.base_resp?.status_code;
    if (code !== 0) return unavailable(Number.isInteger(code) ? 'speech_' + code : 'invalid_response');
    const hex = result?.data?.audio;
    if (typeof hex !== 'string' ||
        hex.length < 256 || hex.length > 3200000 || hex.length % 2 || /[^0-9a-f]/i.test(hex)) return unavailable('invalid_audio');
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return new Response(bytes, {headers: {
      'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'
    }});
  } catch {
    return unavailable(controller.signal.aborted ? 'timeout' : 'connection');
  } finally {
    clearTimeout(timer);
  }
}
