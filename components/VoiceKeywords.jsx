"use client";
import { useRef, useState, useEffect } from "react";
import styles from "./VoiceKeywords.module.css";

const SILENCE_THRESHOLD = 12;
const SILENCE_DURATION = 1800;
const MIN_SPEECH_DURATION = 400;

// ---- Module-level helpers (outside component, so Date.now() isn't flagged as render-impure) ----

function getVolume(analyser) {
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);
  return data.reduce((a, b) => a + b, 0) / data.length;
}

function runMonitorLoop(refs, setters) {
  const analyser = refs.analyserRef.current;
  if (!analyser) return;

  const vol = getVolume(analyser);
  setters.setVolume(vol);
  const isSpeaking = vol > SILENCE_THRESHOLD;
  const recorder = refs.mediaRecorderRef.current;

  if (isSpeaking) {
    setters.setStatus("speaking");
    clearTimeout(refs.silenceTimerRef.current);
    if (recorder?.state === "inactive") {
      refs.speechStartRef.current = Date.now();
      refs.chunksRef.current = [];
      recorder.start();
    }
  } else if (recorder?.state === "recording") {
    if (!refs.silenceTimerRef.current) {
      refs.silenceTimerRef.current = setTimeout(() => {
        const duration = Date.now() - refs.speechStartRef.current;
        refs.silenceTimerRef.current = null;
        if (duration > MIN_SPEECH_DURATION) {
          recorder.stop();
        } else {
          refs.chunksRef.current = [];
        }
        setters.setStatus("listening");
      }, SILENCE_DURATION);
    }
  } else {
    setters.setStatus((s) => (s === "thinking" ? s : "listening"));
  }

  refs.rafRef.current = requestAnimationFrame(() =>
    runMonitorLoop(refs, setters),
  );
}

// ---- Component ----

export default function VoiceKeywords() {
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState("idle");
  const [keywords, setKeywords] = useState([]);
  const [volume, setVolume] = useState(0);

  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const silenceTimerRef = useRef(null);
  const speechStartRef = useRef(null);
  const rafRef = useRef(null);
  const streamRef = useRef(null);
  const requestIdRef = useRef(0);

  const refs = {
    analyserRef,
    mediaRecorderRef,
    chunksRef,
    silenceTimerRef,
    speechStartRef,
    rafRef,
  };
  const setters = { setStatus, setVolume };

  const processAudioChunk = async (blob) => {
    const currentRequestId = ++requestIdRef.current;
    setStatus("thinking");
    try {
      const formData = new FormData();
      formData.append("file", blob, "audio.webm");

      const res = await fetch("/api/process-audio", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error(`Server error: ${res.status}`);

      const { text, keywords: kw } = await res.json();

      if (currentRequestId !== requestIdRef.current) return;

      if (!text || !kw?.length) {
        setStatus("listening");
        return;
      }

      revealKeywords(kw, currentRequestId);
      playKeywords(kw);
    } catch (err) {
      console.error("processAudioChunk error:", err);
      if (currentRequestId === requestIdRef.current) setStatus("listening");
    }
  };

  const revealKeywords = (kw, requestId) => {
    setKeywords([]);
    kw.forEach((word, i) => {
      setTimeout(() => {
        if (requestId !== requestIdRef.current) return;
        setKeywords((prev) => [...prev, word]);
        if (i === kw.length - 1) setStatus("listening");
      }, i * 180);
    });
  };

  const playKeywords = (kw) => {
    if (!kw?.length || !window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(kw.join(", "));
    utterance.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  const startListening = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    audioCtxRef.current = audioCtx;
    analyserRef.current = analyser;

    const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: "audio/webm" });
      chunksRef.current = [];
      if (blob.size > 0) processAudioChunk(blob);
    };
    mediaRecorderRef.current = recorder;

    setListening(true);
    setStatus("listening");
    rafRef.current = requestAnimationFrame(() => runMonitorLoop(refs, setters));
  };

  const stopListening = () => {
    cancelAnimationFrame(rafRef.current);
    clearTimeout(silenceTimerRef.current);
    mediaRecorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    setListening(false);
    setStatus("idle");
    setVolume(0);
  };

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      clearTimeout(silenceTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close();
    };
  }, []);

  const orbScale = 1 + Math.min(volume / 100, 0.6);
  const statusLabel = {
    idle: "Tap to start",
    listening: "Listening…",
    speaking: "Hearing you…",
    thinking: "Extracting keywords…",
  }[status];

  return (
    <div className={styles.page}>
      <div
        className={`${styles.orb} ${status === "thinking" ? styles.orbThinking : ""}`}
        style={{
          transform: `scale(${listening ? orbScale : 1})`,
          boxShadow:
            status === "speaking"
              ? `0 0 ${40 + volume}px rgba(139,92,246,0.8)`
              : status === "thinking"
                ? "0 0 40px rgba(99,102,241,0.6)"
                : "0 0 20px rgba(99,102,241,0.3)",
        }}
        onClick={listening ? stopListening : startListening}
      >
        <span className={styles.orbIcon}>{listening ? "■" : "🎤"}</span>
      </div>

      <p className={styles.statusText}>{statusLabel}</p>

      <div className={styles.keywordRow}>
        {keywords.map((word, i) => (
          <span key={`${word}-${i}`} className={styles.chip}>
            {word}
          </span>
        ))}
      </div>
    </div>
  );
}
