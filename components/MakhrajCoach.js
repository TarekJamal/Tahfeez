'use client';
// تصحيح المخارج: يسجّل تسميع المستخدم، يحلل الصوت والكلمات، ويعطي نصائح وتدريبات
import { useEffect, useRef, useState } from 'react';
import { buildReport, lettersOf, findWordAyah } from '../lib/makhraj';
import { useVoiceCheck, sttMessage } from '../lib/useVoiceCheck';
import { audioUrl, ar } from '../lib/store';
import LetterGuide from './LetterGuide';

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const TONE = {
  warn: 'border-red-500/30 bg-red-500/5',
  info: 'border-sky-500/30 bg-sky-500/5',
  good: 'border-emerald-500/30 bg-emerald-500/5',
};

export default function MakhrajCoach({ quran, surah, ayahs, reciter, onResult, initialN }) {
  const [idx, setIdx] = useState(() => {
    const k = ayahs.findIndex((a) => a.n === initialN);
    return k >= 0 ? k : 0;
  });
  const [report, setReport] = useState(null);
  const [playing, setPlaying] = useState('');
  const [rate, setRate] = useState(0.65);
  const audioRef = useRef(null);
  const ayah = ayahs[Math.min(idx, ayahs.length - 1)];
  const ayahRef = useRef(ayah);
  ayahRef.current = ayah;
  const surahRef = useRef(surah);
  surahRef.current = surah;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const {
    recording, processing, url, transcript, live, metrics, error, sttError, elapsed,
    sttOk, start, stop, reset,
  } = useVoiceCheck({
    expectedLetters: lettersOf(ayah.text).length,
    onFinish: ({ transcript: said, metrics: m }) => {
      const a = ayahRef.current;
      if (!a) return;
      const r = buildReport(a.text, said, m);
      setReport(r);
      try { onResultRef.current?.(r, { sid: surahRef.current.id, n: a.n }); } catch {}
    },
  });

  // تغيير الآية يوقف أي تسجيل ويصفّر النتيجة
  useEffect(() => {
    reset();
    setReport(null);
    audioRef.current?.pause();
    setPlaying('');
  }, [ayah.text, reset]);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  const play = (src, label = 'ayah', r = rate) => {
    audioRef.current?.pause();
    const a = new Audio(src);
    a.playbackRate = r;
    audioRef.current = a;
    setPlaying(label);
    a.onended = () => setPlaying('');
    a.play().catch(() => setPlaying(''));
  };

  const playWord = (word) => {
    const w = String(word).replace(/[^\u0621-\u064A]/g, '');
    const found = findWordAyah(quran || [], w || word);
    if (!found) return;
    play(audioUrl(found.surahId, found.n, reciter), `w:${word}`, 0.6);
  };

  const go = (d) => {
    const ni = Math.min(Math.max(idx + d, 0), ayahs.length - 1);
    if (ni !== idx) setIdx(ni);
  };

  const startRec = () => {
    audioRef.current?.pause();
    setPlaying('');
    setReport(null);
    start();
  };

  const t = report?.text;
  const hasText = !!(transcript || '').trim();
  const wordPct = t ? Math.round(t.wordScore * 100) : 0;
  const letterPct = t ? Math.round(t.letterScore * 100) : 0;
  const clarity = metrics ? Math.round(Math.min(1, metrics.speechRatio) * 100) : 0;

  const scoreCards = [
    ['دقة الكلمات', hasText ? `${ar(wordPct)}٪` : '—', !hasText ? 'opacity-50' : wordPct >= 80 ? 'text-emerald-500' : wordPct >= 50 ? 'text-gold' : 'text-red-500'],
    ['دقة الحروف', hasText ? `${ar(letterPct)}٪` : '—', !hasText ? 'opacity-50' : letterPct >= 85 ? 'text-emerald-500' : letterPct >= 60 ? 'text-gold' : 'text-red-500'],
    ['وضوح الصوت', metrics ? `${ar(clarity)}٪` : '—', clarity >= 55 ? 'text-emerald-500' : 'text-gold'],
    ['السرعة', metrics?.lettersPerSec ? `${ar(metrics.lettersPerSec)} حرف/ث` : '—', (metrics?.lettersPerSec || 0) > 16 ? 'text-red-500' : 'text-emerald-500'],
  ];

  return (
    <div className="space-y-4">
      {/* اختيار الآية والتسجيل */}
      <div className="card space-y-4 p-4 md:p-6">
        <p className="rounded-xl bg-gold/10 p-2.5 text-xs leading-6">
          🎯 استمع للآية، ثم سجّل تسميعك. سنقارن نطقك بالآية، ونحدد الحروف التي قد تحتاج تصحيح مخرج،
          مع شرح المخرج وكلمات للتدريب. (تحليل تقريبي — التصحيح النهائي عند مُقرئ متقن)
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="opacity-80">سورة {surah.name} — الآية {ar(ayah.n)} ({ar(idx + 1)} من {ar(ayahs.length)})</span>
          <div className="flex gap-2">
            <button className="btn-ghost !min-h-0 px-3 py-1" disabled={recording || idx === 0} onClick={() => go(-1)}>⏮</button>
            <button className="btn-ghost !min-h-0 px-3 py-1" disabled={recording || idx >= ayahs.length - 1} onClick={() => go(1)}>⏭</button>
          </div>
        </div>

        <p className="text-center font-quran text-3xl leading-[2.3] md:text-5xl">
          {ayah.text} <span className="text-gold">﴿{ar(ayah.n)}﴾</span>
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-gold" disabled={recording} onClick={() => play(audioUrl(surah.id, ayah.n, reciter), 'ayah')}>
            🔉 استمع للقارئ
          </button>
          <label className="flex items-center gap-1 text-xs">
            <input type="range" min="50" max="100" step="5" value={rate * 100}
              onChange={(e) => setRate(+e.target.value / 100)} />
            سرعة {ar(Math.round(rate * 100))}٪
          </label>
          {!recording ? (
            <button className="btn-main" onClick={startRec} disabled={processing}>
              {processing ? '⏳ جارٍ التحليل…' : '🎙️ سجّل تسميعك'}
            </button>
          ) : (
            <button className="btn-main animate-pulse" onClick={stop}>⏹ أنهيت التسميع ({fmt(elapsed)})</button>
          )}
          {report && (
            <button className="btn-ghost" onClick={() => { reset(); setReport(null); }}>🔄 تسجيل جديد</button>
          )}
        </div>

        {recording && (
          <div className="rounded-xl bg-emerald-500/10 p-3 text-sm">
            <p className="min-h-[1.5rem]">{live ? `أسمعك: ${live}` : 'بانتظار صوتك… اقرأ الآية بوضوح وقرب الميكروفون.'}</p>
            {playing && <p className="mt-1 text-xs text-gold">🔊 يُشغّل الآن المرجع الصوتي — التسجيل مستمر.</p>}
          </div>
        )}

        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{error}</p>}
        {sttError && !recording && <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-600">{sttMessage(sttError)}</p>}
        {!sttOk && !error && (
          <p className="text-xs opacity-60">التفريغ الآلي غير مدعوم في هذا المتصفح؛ سيُعرض تحليل الصوت فقط. يعمل بكفاءة على Chrome/Edge.</p>
        )}

        {url && (
          <div className="space-y-1">
            <p className="text-xs opacity-60">تسجيلك (اسمع نفسك وقارنه بالقارئ):</p>
            <audio controls src={url} className="h-10 w-full" />
          </div>
        )}
      </div>

      {/* التقرير */}
      {processing && <div className="card p-6 text-center text-sm">⏳ جارٍ تحليل الصوت والكلمات…</div>}

      {report && !processing && (
        <>
          <div className="card space-y-4 p-4 md:p-6">
            <h3 className="font-bold">📋 تحليل التسميع</h3>
            <div className="grid grid-cols-2 gap-2 text-center md:grid-cols-4">
              {scoreCards.map(([l, v, c]) => (
                <div key={l} className="rounded-xl bg-emerald-900/5 p-2 dark:bg-white/5">
                  <div className={`text-xl font-bold ${c}`}>{v}</div>
                  <div className="text-[11px] opacity-70">{l}</div>
                </div>
              ))}
            </div>

            {transcript ? (
              <p className="text-sm opacity-80">فهمتُ منك: <span className="font-quran text-lg">{transcript}</span></p>
            ) : (
              <p className="text-sm opacity-80">لم يصل نص من التسجيل؛ اعتمدنا على الصوت فقط.</p>
            )}

            <div className="space-y-2">
              {report.findings.map((f) => (
                <div key={f.id} className={`rounded-2xl border p-3 text-sm ${TONE[f.tone] || TONE.info}`}>
                  <p className="font-bold">{f.icon} {f.title}</p>
                  <p className="mt-1 leading-7 opacity-90">{f.body}</p>
                  {!!f.examples?.length && (
                    <p className="mt-1 text-xs opacity-70">مواضع ملاحظتها: <span className="font-quran text-base">{f.examples.join('، ')}</span></p>
                  )}
                  {!!f.drills?.length && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {f.drills.map((w) => (
                        <button key={w} onClick={() => playWord(w)}
                          className="rounded-full border border-gold/50 px-3 py-1 font-quran text-base text-gold">
                          {playing === `w:${w}` ? '🔊' : '▶'} {w}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-emerald-500/10 p-3 text-sm leading-7">
              <p className="font-bold">🧭 خطة تدريب سريعة</p>
              <ol className="mr-4 mt-1 list-decimal space-y-1">
                <li>استمع للكلمة من القارئ بسرعة بطيئة، وركّز على موضع الحرف في الفم.</li>
                <li>ردّد الكلمة ٣ مرات ببطء مع وضع يدك على الحلق أو الشفتين حسب المخرج.</li>
                <li>سجّل الكلمة وحدها، ثم كرّر الآية كاملة وأعد التحليل.</li>
              </ol>
            </div>

            <p className="text-xs opacity-60">
              ⚠️ هذا تحليل تقريبي يعتمد على التفريغ الآلي وقياسات الصوت، وليس حكماً قطعياً على المخارج أو التجويد.
              اعرض تلاوتك على مُقرئ متقن لأخذ الإجازة والتصحيح النهائي.
            </p>
          </div>
        </>
      )}

      <LetterGuide quran={quran} reciter={reciter} />
    </div>
  );
}
