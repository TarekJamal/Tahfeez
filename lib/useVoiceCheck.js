'use client';
// تسجيل صوتي + تفريغ آلي (Web Speech API) + قياسات الصوت في خطوة واحدة
import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeBlob, analyzeLevels } from './audioAnalysis';

const SpeechClass = () =>
  typeof window === 'undefined' ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);

const AudioCtxClass = () =>
  typeof window === 'undefined' ? null : (window.AudioContext || window.webkitAudioContext);

const LANGS = ['ar-SA', 'ar-EG', 'ar'];

export const sttMessage = (code) => ({
  'not-allowed': 'المتصفح منع خدمة التعرف على الكلام. اسمح بالميكروفون واستخدم Chrome أو Edge (متصفح Brave يمنعها).',
  'service-not-allowed': 'المتصفح منع خدمة التعرف على الكلام. اسمح بالميكروفون واستخدم Chrome أو Edge.',
  'audio-capture': 'تعذّر استخدام الميكروفون للتعرف على الكلام. أغلق أي تطبيق آخر يستخدمه ثم أعد المحاولة.',
  network: 'خدمة التعرف على الكلام تحتاج اتصالاً بالإنترنت وتعذّر الوصول إليها.',
  'language-not-supported': 'المتصفح لا يدعم التعرف على العربية.',
  'start-failed': 'تعذّر بدء التعرف على الكلام.',
} [code] || `تعذّر التعرف على الكلام (${code}).`);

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
  const [sttEnabled, setSttEnabled] = useState(true);
  // مستوى الميكروفون الحالي 0..1 لتأكيد وصول الصوت أثناء التسجيل
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);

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
  const sttEnabledRef = useRef(true);

  // قياس مستوى الصوت الحي + نسخة احتياطية للقياسات إن فشل فك الترميز
  const meterRef = useRef(null);
  const audioCtxRef = useRef(null);
  const levelsRef = useRef([]);
  const peakRef = useRef(0);
  const stopWaitRef = useRef(null);
  const blobSizeRef = useRef(0);

  expectedRef.current = expectedLetters;
  finishRef.current = onFinish;

  useEffect(() => { setSttOk(!!SpeechClass()); }, []);

  const clearTimer = () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };

  const stopMeter = () => {
    if (meterRef.current) { clearInterval(meterRef.current); meterRef.current = null; }
    try { audioCtxRef.current?.close(); } catch {}
    audioCtxRef.current = null;
  };

  const reset = useCallback(() => {
    clearTimer();
    stopMeter();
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
    levelsRef.current = []; peakRef.current = 0; blobSizeRef.current = 0; stopWaitRef.current = null;
    chunksRef.current = [];
    setRecording(false); setProcessing(false); setUrl(null); setTranscript('');
    setLive(''); setMetrics(null); setError(''); setSttError(''); setElapsed(0);
    setLevel(0); setPeak(0);
  }, []);

  // تنظيف عند الخروج من الصفحة/المكوّن
  useEffect(() => () => {
    cancelledRef.current = true;
    clearTimer();
    stopMeter();
    wantRef.current = false;
    try { recogRef.current?.abort(); } catch {}
    try { if (recRef.current?.state && recRef.current.state !== 'inactive') recRef.current.stop(); } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (urlRef.current) { try { URL.revokeObjectURL(urlRef.current); } catch {} }
  }, []);

  // مراقبة مستوى الميكروفون أثناء التسجيل (تؤكد أن الصوت واصل فعلاً)
  const startMeter = useCallback((stream) => {
    const AC = AudioCtxClass();
    if (!AC) return;
    try {
      const ctx = new AC();
      audioCtxRef.current = ctx;
      try { ctx.resume(); } catch {}
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.6;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      levelsRef.current = [];
      peakRef.current = 0;
      meterRef.current = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const db = 20 * Math.log10(rms + 1e-9);
        levelsRef.current.push(db);
        if (levelsRef.current.length > 900) levelsRef.current.shift(); // آخر ~90 ثانية
        const norm = Math.max(0, Math.min(1, (db + 60) / 60));
        if (norm > peakRef.current) {
          peakRef.current = norm;
          setPeak(norm);
        }
        setLevel(norm);
      }, 100);
    } catch {
      // المراقبة اختيارية؛ التسجيل يكمل بدونها
    }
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
      setError('هذا المتصفح لا يدعم التسجيل الصوتي. جرّب Chrome أو Edge، وتأكد أن الصفحة تفتح على https أو localhost.');
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    } catch {
      startingRef.current = false;
      setError('تعذّر الوصول إلى الميكروفون. اسمح للمتصفح باستخدامه من أيقونة القفل بجوار العنوان ثم أعد المحاولة.');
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
      startMeter(stream);
      setRecording(true); setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      startSTT(SR);
      return;
    }

    try {
      startMeter(stream);
      const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = types.find((t) => MR.isTypeSupported?.(t));
      const mr = new MR(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      blobSizeRef.current = 0;
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (cancelledRef.current) { stopWaitRef.current?.(); stopWaitRef.current = null; return; }
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        blobSizeRef.current = blob.size;
        if (urlRef.current) { try { URL.revokeObjectURL(urlRef.current); } catch {} }
        const u = URL.createObjectURL(blob);
        urlRef.current = u;
        setUrl(u);
        decodeRef.current = analyzeBlob(blob, expectedRef.current)
          .then((m) => { metricsRef.current = m; return m; })
          .catch(() => null);
        stopWaitRef.current?.();
        stopWaitRef.current = null;
      };
      mr.start(250);
      recRef.current = mr;
      startingRef.current = false;
      setRecording(true); setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      if (SR && sttEnabledRef.current) startSTT(SR);
    } catch {
      startingRef.current = false;
      stopMeter();
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setError('تعذّر بدء التسجيل الصوتي.');
    }
  }, [reset, startMeter, startSTT]);

  const stop = useCallback(async () => {
    if (!recRef.current && !wantRef.current && !streamRef.current) return null;
    clearTimer();
    stopMeter();
    setRecording(false);
    setProcessing(true);
    setLevel(0);
    wantRef.current = false;
    const hadSTT = !!recogRef.current;
    try { recogRef.current?.stop(); } catch {}
    recogRef.current = null;

    // ننتظر إغلاق المسجّل (وصول آخر البيانات) قبل قراءة حجم الملف
    let waitStop = null;
    if (recRef.current && recRef.current.state !== 'inactive') {
      waitStop = new Promise((r) => { stopWaitRef.current = r; });
      try { recRef.current.stop(); } catch {}
    }
    recRef.current = null;
    if (waitStop) {
      await Promise.race([
        waitStop,
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    }

    // ننتظر التفريغ النهائي ثم ننتظر فك ترميز الصوت إن لم ينتهِ
    await new Promise((r) => setTimeout(r, hadSTT ? 1400 : 80));

    const text = (finalRef.current + ' ' + interimRef.current).replace(/\s+/g, ' ').trim();
    interimRef.current = '';
    let m = metricsRef.current;
    if (decodeRef.current) { try { m = await decodeRef.current; } catch {} }
    // احتياطي: قياسات من مستويات الصوت الحية إن فشل فك ترميز الملف
    if (!m) m = analyzeLevels(levelsRef.current, 10, expectedRef.current);

    setMetrics(m || null);
    setTranscript(text);
    setLive('');
    setProcessing(false);
    setPeak(peakRef.current);

    // تسجيل شبه فارغ: نوضّح السبب بدل الرسالة المبهمة
    if (blobSizeRef.current === 0 && !text && (!m || m.speechRatio < 0.05)) {
      setError('التسجيل وصل لكنه لا يحتوي صوتاً واضحاً. تأكد من اختيار الميكروفون الصحيح واسمح بالوصول، ثم سجّل مرة أخرى بصوت مسموع.');
    }

    const result = { transcript: text, metrics: m || null, url: urlRef.current || null, blobSize: blobSizeRef.current };
    try { finishRef.current?.(result); } catch {}
    return result;
  }, []);

  const setStt = useCallback((v) => {
    sttEnabledRef.current = !!v;
    setSttEnabled(!!v);
    if (!v) { wantRef.current = false; try { recogRef.current?.abort(); } catch {} recogRef.current = null; setLive(''); }
  }, []);

  return {
    recording, processing, url, transcript, live, metrics, error, sttError, elapsed,
    sttOk, sttEnabled, setStt, level, peak, start, stop, reset, setError,
  };
}
