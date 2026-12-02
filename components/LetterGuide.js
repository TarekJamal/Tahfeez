'use client';
// دليل مخارج الحروف: مخرج كل حرف + أخطاؤه الشائعة + تدريب صوتي بكلمة قرآنية
import { useMemo, useRef, useState } from 'react';
import { LETTERS, MAKHRAJ_GROUPS, findWordAyah } from '../lib/makhraj';
import { audioUrl } from '../lib/store';

export default function LetterGuide({ quran, reciter }) {
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState('ح');
  const [playing, setPlaying] = useState('');
  const ref = useRef(null);

  const letters = useMemo(
    () => Object.keys(LETTERS).filter((ch) => filter === 'all' || LETTERS[ch].group === filter),
    [filter]
  );
  const info = LETTERS[sel];
  const group = MAKHRAJ_GROUPS[info?.group] || {};

  const play = (word, rate = 0.65) => {
    const found = findWordAyah(quran || [], word);
    if (!found) return;
    ref.current?.pause();
    const a = new Audio(audioUrl(found.surahId, found.n, reciter));
    a.playbackRate = rate;
    ref.current = a;
    setPlaying(word);
    a.onended = () => setPlaying('');
    a.play().catch(() => setPlaying(''));
  };

  return (
    <div className="card space-y-4 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">🗣️ دليل المخارج والتدريب</h3>
        <div className="flex flex-wrap gap-1 text-xs">
          <button className={`rounded-full px-3 py-1 ${filter === 'all' ? 'bg-gold text-navy' : 'border border-emerald-500/30'}`} onClick={() => setFilter('all')}>الكل</button>
          {Object.entries(MAKHRAJ_GROUPS).map(([id, g]) => (
            <button key={id} onClick={() => setFilter(id)}
              className={`rounded-full px-3 py-1 ${filter === id ? 'bg-gold text-navy' : 'border border-emerald-500/30'}`}>{g.label}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10 md:grid-cols-12">
        {letters.map((ch) => (
          <button key={ch} onClick={() => setSel(ch)}
            className={`aspect-square rounded-xl border text-2xl font-quran transition ${sel === ch ? 'border-gold bg-gold/20 text-gold' : 'border-emerald-900/10 hover:bg-emerald-500/10 dark:border-white/10'}`}>
            {ch}
          </button>
        ))}
      </div>

      {info && (
        <div className="space-y-3 rounded-2xl border border-gold/25 bg-gold/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-quran text-5xl text-gold">{sel}</span>
              <div>
                <p className="font-bold">{info.name}</p>
                <p className="text-xs opacity-70">{group.label} — {info.makhraj}</p>
              </div>
            </div>
          </div>

          <p className="text-sm leading-7">{info.detail}</p>

          <div className="text-sm">
            <p className="mb-1 font-bold text-red-500/90">أخطاء شائعة</p>
            <div className="flex flex-wrap gap-1.5">
              {info.errors.map((e) => <span key={e} className="rounded-full bg-red-500/10 px-2.5 py-1 text-xs text-red-500">{e}</span>)}
            </div>
          </div>

          <p className="rounded-xl bg-emerald-500/10 p-3 text-sm leading-7">💡 {info.tip}</p>

          <div className="text-sm">
            <p className="mb-1 font-bold">تدرّب على الكلمة (استمع ببطء ثم ردد)</p>
            <div className="flex flex-wrap gap-2">
              {info.drills.map((w) => (
                <button key={w} onClick={() => play(w)} className="btn-ghost !min-h-0 px-3 py-1.5 font-quran text-lg">
                  {playing === w ? '🔊' : '▶'} {w}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs opacity-60">يُشغّل القارئ الآية التي وردت فيها الكلمة بسرعة بطيئة (٪٦٥).</p>
          </div>
        </div>
      )}
    </div>
  );
}
