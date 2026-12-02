// قياسات صوتية من تسجيل المستخدم: مستوى الصوت، الضجيج، السرعة، طول الصوت الممتد
// تُستخدم كمؤشرات مساعدة بجانب نص التفريغ، وليست تحليلاً مخبرياً للمخارج.

const dbfs = (rms) => 20 * Math.log10(rms + 1e-9);

const percentile = (arr, p) => {
  if (!arr.length) return -90;
  const a = Float32Array.from(arr).sort();
  const k = Math.min(a.length - 1, Math.max(0, Math.floor((a.length - 1) * p)));
  return a[k];
};

export function analyzePcm(samples, sampleRate, expectedLetters = 0) {
  const frame = Math.max(128, Math.round(sampleRate * 0.02)); // 20ms
  const frameMs = (frame / sampleRate) * 1000;
  const count = Math.floor(samples.length / frame);
  if (!count) return null;

  const levels = new Array(count);
  let clipped = 0;
  for (let f = 0; f < count; f++) {
    let sum = 0, peak = 0;
    const start = f * frame;
    for (let i = 0; i < frame; i++) {
      const v = samples[start + i];
      sum += v * v;
      const av = Math.abs(v);
      if (av > peak) peak = av;
    }
    levels[f] = dbfs(Math.sqrt(sum / frame));
    if (peak > 0.98) clipped++;
  }

  const noiseDb = percentile(levels, 0.1);
  // عتبة الكلام: أعلى من أرضية الضجيج بمسافة آمنة، ومقيّدة حتى لا نعدّ الضجيج كلاماً
  const threshold = Math.max(-52, Math.min(noiseDb + 9, -26));
  const speech = levels.map((v) => v > threshold);
  const speechCount = speech.filter(Boolean).length;

  // أطول مقطع صوتي متصل (مؤشر تقريبي للمد)
  let longest = 0, run = 0;
  for (const s of speech) {
    if (s) { run++; if (run > longest) longest = run; }
    else run = 0;
  }

  // عدد التوقفات الطويلة داخل الكلام
  let pauses = 0, gap = 0, seen = false;
  for (const s of speech) {
    if (s) { if (seen && gap * frameMs >= 250) pauses++; gap = 0; seen = true; }
    else if (seen) gap++;
  }

  let levelSum = 0, levelN = 0;
  for (let f = 0; f < count; f++) if (speech[f]) { levelSum += levels[f]; levelN++; }

  const duration = samples.length / sampleRate;
  const voicedSec = (speechCount * frameMs) / 1000;

  return {
    duration: Math.round(duration * 10) / 10,
    levelDb: levelN ? Math.round(levelSum / levelN) : -90,
    noiseDb: Math.round(noiseDb),
    speechRatio: count ? Math.round((speechCount / count) * 100) / 100 : 0,
    clipRatio: count ? Math.round((clipped / count) * 1000) / 1000 : 0,
    longestVoiced: Math.round((longest * frameMs) / 10) / 100,
    pauses,
    voicedSec: Math.round(voicedSec * 10) / 10,
    lettersPerSec: voicedSec > 0.2 && expectedLetters ? Math.round((expectedLetters / voicedSec) * 10) / 10 : 0,
  };
}

// قياسات بديلة من مستويات الصوت الحية (تُجمع أثناء التسجيل عبر AnalyserNode)
// نستخدمها إذا فشل فك ترميز ملف التسجيل، حتى لا يضيع التحليل بالكامل.
export function analyzeLevels(levels, rateHz = 10, expectedLetters = 0) {
  if (!Array.isArray(levels) || levels.length < 3) return null;
  const frameMs = 1000 / rateHz;
  const noiseDb = percentile(levels, 0.1);
  const threshold = Math.max(-52, Math.min(noiseDb + 9, -26));
  const speech = levels.map((v) => v > threshold);
  const speechCount = speech.filter(Boolean).length;

  let longest = 0, run = 0;
  for (const s of speech) {
    if (s) { run++; if (run > longest) longest = run; } else run = 0;
  }

  let pauses = 0, gap = 0, seen = false;
  for (const s of speech) {
    if (s) { if (seen && gap * frameMs >= 250) pauses++; gap = 0; seen = true; }
    else if (seen) gap++;
  }

  let sum = 0, n = 0;
  for (let i = 0; i < levels.length; i++) if (speech[i]) { sum += levels[i]; n++; }

  const duration = (levels.length * frameMs) / 1000;
  const voicedSec = (speechCount * frameMs) / 1000;
  return {
    duration: Math.round(duration * 10) / 10,
    levelDb: n ? Math.round(sum / n) : -90,
    noiseDb: Math.round(noiseDb),
    speechRatio: Math.round((speechCount / levels.length) * 100) / 100,
    clipRatio: 0,
    longestVoiced: Math.round((longest * frameMs) / 10) / 100,
    pauses,
    voicedSec: Math.round(voicedSec * 10) / 10,
    lettersPerSec: voicedSec > 0.2 && expectedLetters ? Math.round((expectedLetters / voicedSec) * 10) / 10 : 0,
    estimated: true,
  };
}

// فك ترميز تسجيل المتصفح (webm/ogg/mp4) إلى عينات PCM أحادية
export async function analyzeBlob(blob, expectedLetters = 0) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  try {
    const buf = await blob.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const ch = audio.getChannelData(0);
    // إذا كان الصوت طويلاً جداً نأخذ عينة كل 1 لثانية؟ لا: نحتفظ بالدقة لكن نحدّ الطول بـ 60 ثانية
    const max = Math.min(ch.length, audio.sampleRate * 60);
    return analyzePcm(ch.subarray(0, max), audio.sampleRate, expectedLetters);
  } catch {
    return null;
  } finally {
    try { ctx.close(); } catch {}
  }
}
