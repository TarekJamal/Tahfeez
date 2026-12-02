'use client';
// تسجيل صوتي + تفريغ آلي (Web Speech API) + قياسات الصوت في خطوة واحدة
import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeBlob } from './audioAnalysis';

const SpeechClass = () =>
  typeof window === 'undefined' ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);

const LANGS = ['ar-SA', 'ar-EG', 'ar'];

export const sttMessage = (code) => ({
  'not-allowed': 'المتصفح منع خدمة التعرف على الكلام. اسمح بالميكروفون واستخدم Chrome أو Edge (متصفح Brave يمنعها).',
  'service-not-allowed': 'المتصفح منع خدمة التعرف على الكلام. اسمح بالميكروفون واستخدم Chrome أو Edge.',
  'audio-capture': 'تعذّر استخدام الميكروفون للتعرف على الكلام. أغلق أي تطبيق آخر يستخدمه ثم أعد المحاولة.',
  network: 'خدمة التعرف على الكلام تحتاج اتصالاً بالإنترنت وتعذّر الوصول إليها.',
  'language-not-supported': 'المتصفح لا يدعم التعرف على العربية.',
  'start-failed': 'تعذّر بدء التعرف على الكلام.',
}[code] || `تعذّر التعرف على الكلام (${code}).`);

export function useVoiceCheck({ expectedLetters = 0, onFinish } = {}) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [url, setUrl] = useState(null);
  const [transcript, setTranscript] = useState('');
  const [live, setLive] = useState('');
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [sttError, setSttError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [sttOk, setSttOk] = useState(false);

  const recRef = useRef(null);
  const recogRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const finalRef = useRef('');
  const interimRef = useRef('');
  const wantRef = useRef(false);
  const urlRef = useRef(null);
  const metricsRef = useRef(null);
  const decodeRef = useRef(null);
  const cancelledRef = useRef(false);
  const startingRef = useRef(false);
  const timerRef = useRef(null);
  const expectedRef = useRef(expectedLetters);
  const finishRef = useRef(onFinish);
  expectedRef.current = expectedLetters;
  finishRef.current = onFinish;

  useEffect(() => { setSttOk(!!SpeechClass()); }, []);

  const clearTimer = () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };

  const reset = useCallback(() => {
    clearTimer();
    startingRef.current = false;
    wantRef.current = false;
    cancelledRef.current = true;
    try { recogRef.current?.abort(); } catch {}
    recogRef.current = null;
    try { if (recRef.current?.state && recRef.current.state !== 'inactive') recRef.current.stop(); } catch {}
    recRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (urlRef.current) { try { URL.revokeObjectURL(urlRef.current); } catch {} }
    urlRef.current = null;
    finalRef.current = ''; interimRef.current = ''; metricsRef.current = null; decodeRef.current = null;
    chunksRef.current = [];
    setRecording(false); setProcessing(false); setUrl(null); setTranscript('');
    setLive(''); setMetrics(null); setError(''); setSttError(''); setElapsed(0);
  }, []);

  // تنظيف عند الخروج من الصفحة/المكوّن
  useEffect(() => () => {
    cancelledRef.current = true;
    clearTimer();
    wantRef.current = false;
    try { recogRef.current?.abort(); } catch {}
    try { if (recRef.current?.state && recRef.current.state !== 'inactive') recRef.current.stop(); } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (urlRef.current) { try { URL.revokeObjectURL(urlRef.current); } catch {} }
  }, []);

  const startSTT = useCallback((SR) => {
    let li = 0;
    wantRef.current = true;
    finalRef.current = ''; interimRef.current = '';
    setSttError('');
    const make = () => {
      const rec = new SR();
      let interim = '';
      rec.lang = LANGS[li];
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        interim = '';
        for (let k = e.resultIndex; k < e.results.length; k++) {
          const r = e.results[k];
          if (r.isFinal) finalRef.current += ' ' + r[0].transcript;
          else interim += ' ' + r[0].transcript;
        }
        interimRef.current = interim;
        setLive((finalRef.current + ' ' + interim).replace(/\s+/g, ' ').trim());
      };
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        if (e.error === 'language-not-supported' && li < LANGS.length - 1) { li++; return; }
        setSttError(e.error);
        wantRef.current = false;
      };
      rec.onend = () => {
        if (interim) { finalRef.current += ' ' + interim; interim = ''; interimRef.current = ''; }
        if (wantRef.current) {
          try { const nx = make(); nx.start(); recogRef.current = nx; } catch {}
        }
      };
      recogRef.current = rec;
      return rec;
    };
    try { make().start(); } catch { setSttError('start-failed'); }
  }, []);

  const start = useCallback(async () => {
    if (startingRef.current || recRef.current || wantRef.current) return;
    reset();
    startingRef.current = true;
    cancelledRef.current = false;
    setProcessing(false);

    const SR = SpeechClass();
    const MR = typeof window !== 'undefined' ? window.MediaRecorder : null;

    if (!navigator.mediaDevices?.getUserMedia) {
      startingRef.current = false;
      setError('هذا المتصفح لا يدعم التسجيل الصوتي.');
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    } catch {
      startingRef.current = false;
      setError('تعذّر الوصول إلى الميكروفون. اسمح للمتصفح باستخدامه ثم أعد المحاولة.');
      return;
    }
    streamRef.current = stream;

    // بدون MediaRecorder: نكتفي بالتفريغ الآلي إن كان متاحاً
    if (!MR) {
      startingRef.current = false;
      if (!SR) {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setError('متصفحك لا يدعم تسجيل الصوت ولا التعرف على الكلام. استخدم Chrome أو Edge.');
        return;
      }
      setRecording(true); setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      startSTT(SR);
      return;
    }

    try {
      const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = types.find((t) => MR.isTypeSupported?.(t));
      const mr = new MR(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (cancelledRef.current) return;
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (urlRef.current) { try { URL.revokeObjectURL(urlRef.current); } catch {} }
        const u = URL.createObjectURL(blob);
        urlRef.current = u;
        setUrl(u);
        decodeRef.current = analyzeBlob(blob, expectedRef.current)
          .then((m) => { metricsRef.current = m; return m; })
          .catch(() => null);
      };
      mr.start(250);
      recRef.current = mr;
      startingRef.current = false;
      setRecording(true); setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      if (SR) startSTT(SR);
    } catch {
      startingRef.current = false;
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setError('تعذّر بدء التسجيل الصوتي.');
    }
  }, [reset, startSTT]);

  const stop = useCallback(async () => {
    if (!recRef.current && !wantRef.current && !streamRef.current) return null;
    clearTimer();
    setRecording(false);
    setProcessing(true);
    wantRef.current = false;
    const hadSTT = !!recogRef.current;
    try { recogRef.current?.stop(); } catch {}
    recogRef.current = null;
    if (recRef.current && recRef.current.state !== 'inactive') {
      try { recRef.current.stop(); } catch {}
    }
    recRef.current = null;

    // ننتظر التفريغ النهائي ثم ننتظر فك ترميز الصوت إن لم ينتهِ
    await new Promise((r) => setTimeout(r, hadSTT ? 1400 : 60));
    const text = (finalRef.current + ' ' + interimRef.current).replace(/\s+/g, ' ').trim();
    interimRef.current = '';
    let m = metricsRef.current;
    if (decodeRef.current) { try { m = await decodeRef.current; } catch {} }
    setMetrics(m || null);
    setTranscript(text);
    setLive('');
    setProcessing(false);
    const result = { transcript: text, metrics: m || null, url: urlRef.current || null };
    try { finishRef.current?.(result); } catch {}
    return result;
  }, []);

  return {
    recording, processing, url, transcript, live, metrics, error, sttError, elapsed,
    sttOk, start, stop, reset, setError,
  };
}
