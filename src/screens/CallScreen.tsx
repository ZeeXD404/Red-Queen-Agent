import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  ChevronDown,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  ScrollText,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  LIVE_VOICE_OPTIONS,
  base64ToBytes,
  bytesToBase64,
  computeRmsLevel,
  float32ToPcm16Bytes,
  formatCallDuration,
  pcm16BytesToFloat32,
  resampleFloat32,
  type LiveVoiceName,
} from '../core/liveCallAudio';
import { gateway } from '../services/gatewayClient';

type CallPhase = 'idle' | 'connecting' | 'live' | 'error';

interface TranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

export const CallScreen: React.FC = () => {
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [statusNote, setStatusNote] = useState('Ready for voice or video call');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [voice, setVoice] = useState<LiveVoiceName>('Kore');
  const [language, setLanguage] = useState<'auto' | 'id' | 'en'>('auto');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [screenOn, setScreenOn] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showTranscript, setShowTranscript] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveAiCaption, setLiveAiCaption] = useState('');

  // Mutable refs for real-time audio/video callbacks (avoid stale closures)
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoTimerRef = useRef<number | null>(null);
  const callTimerRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const micMutedRef = useRef(false);
  const cameraOnRef = useRef(false);
  const screenOnRef = useRef(false);
  const speakingTimerRef = useRef<number | null>(null);
  const canShareScreen =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  const clearScheduledAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setAiSpeaking(false);
  }, []);

  const stopVideoStream = useCallback(() => {
    if (videoTimerRef.current !== null) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
    if (videoStreamRef.current) {
      for (const track of videoStreamRef.current.getTracks()) {
        track.stop();
      }
      videoStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    cameraOnRef.current = false;
    screenOnRef.current = false;
    setCameraOn(false);
    setScreenOn(false);
  }, []);

  const teardownCall = useCallback(
    (opts?: { keepError?: boolean; nextStatus?: string }) => {
      if (callTimerRef.current !== null) {
        window.clearInterval(callTimerRef.current);
        callTimerRef.current = null;
      }
      if (speakingTimerRef.current !== null) {
        window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      stopVideoStream();
      clearScheduledAudio();

      if (processorRef.current) {
        processorRef.current.onaudioprocess = null;
        try {
          processorRef.current.disconnect();
        } catch {
          // ignore
        }
        processorRef.current = null;
      }
      if (micStreamRef.current) {
        for (const track of micStreamRef.current.getTracks()) {
          track.stop();
        }
        micStreamRef.current = null;
      }
      if (inputCtxRef.current) {
        inputCtxRef.current.close().catch(() => {});
        inputCtxRef.current = null;
      }
      if (outputCtxRef.current) {
        outputCtxRef.current.close().catch(() => {});
        outputCtxRef.current = null;
      }
      if (wsRef.current) {
        const socket = wsRef.current;
        wsRef.current = null;
        try {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'end' }));
          }
          socket.close();
        } catch {
          // ignore
        }
      }
      setAudioLevel(0);
      setAiSpeaking(false);
      if (!opts?.keepError) {
        setPhase('idle');
        setStatusNote(opts?.nextStatus ?? 'Ready for voice or video call');
      }
    },
    [clearScheduledAudio, stopVideoStream],
  );

  useEffect(() => {
    return () => {
      teardownCall();
    };
  }, [teardownCall]);

  const appendTranscript = useCallback((role: 'user' | 'assistant', chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    if (role === 'user') {
      setLiveUserCaption((prev) => (prev ? `${prev} ${clean}`.slice(-220) : clean));
    } else {
      setLiveAiCaption((prev) => (prev ? `${prev}${clean}` : clean).slice(-260));
    }
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && Date.now() - last.timestamp < 5000) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: role === 'user' ? `${last.text} ${clean}`.trim() : `${last.text}${clean}`,
          timestamp: Date.now(),
        };
        return updated;
      }
      return [
        ...prev.slice(-80),
        { id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role, text: clean, timestamp: Date.now() },
      ];
    });
  }, []);

  const playPcmChunk = useCallback((b64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx || !b64) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const bytes = base64ToBytes(b64);
    const samples = pcm16BytesToFloat32(bytes);
    if (samples.length === 0) return;

    const rms = computeRmsLevel(samples);
    setAudioLevel((prev) => prev * 0.35 + rms * 0.65);
    setAiSpeaking(true);

    const buffer = ctx.createBuffer(1, samples.length, LIVE_OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.add(source);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        if (speakingTimerRef.current !== null) window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = window.setTimeout(() => {
          setAiSpeaking(false);
          setAudioLevel(0);
        }, 180);
      }
    };
  }, []);

  const startFramePump = useCallback((stream: MediaStream, mode: 'camera' | 'screen') => {
    stopVideoStream();
    videoStreamRef.current = stream;
    if (videoElRef.current) {
      videoElRef.current.srcObject = stream;
      videoElRef.current.play().catch(() => {});
    }
    if (mode === 'camera') {
      cameraOnRef.current = true;
      setCameraOn(true);
      setScreenOn(false);
    } else {
      screenOnRef.current = true;
      setScreenOn(true);
      setCameraOn(false);
    }

    const sendFrame = () => {
      const ws = wsRef.current;
      const video = videoElRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !video || video.readyState < 2) return;
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = canvas;
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      const maxDim = mode === 'screen' ? 960 : 640;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', mode === 'screen' ? 0.65 : 0.62);
      const base64 = dataUrl.split(',')[1];
      if (!base64) return;
      ws.send(JSON.stringify({ type: 'video', video: base64, mimeType: 'image/jpeg' }));
    };

    // Send an immediate frame once playing, then max 1 FPS
    window.setTimeout(sendFrame, 350);
    videoTimerRef.current = window.setInterval(sendFrame, 1000);

    const [videoTrack] = stream.getVideoTracks();
    if (videoTrack) {
      videoTrack.addEventListener('ended', () => {
        stopVideoStream();
      });
    }
  }, [stopVideoStream]);

  const startCall = useCallback(async (opts?: { enableCamera?: boolean }) => {
    setErrorMsg(null);
    setLiveUserCaption('');
    setLiveAiCaption('');
    setElapsedSec(0);
    setPhase('connecting');
    setStatusNote('Requesting microphone…');

    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase('error');
      setErrorMsg('Your browser or WebView does not support live microphone/camera access.');
      return;
    }

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      micStreamRef.current = micStream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const inputCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
      const outputCtx = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      if (inputCtx.state === 'suspended') await inputCtx.resume();
      if (outputCtx.state === 'suspended') await outputCtx.resume();

      setStatusNote('Connecting to Gemini Live…');
      const wsBase = gateway.getWebSocketUrl('/ws/call');
      const wsUrl = `${wsBase}?voice=${encodeURIComponent(voice)}&language=${encodeURIComponent(language)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (event) => {
          if (micMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const rawSamples = event.inputBuffer.getChannelData(0);
          const rms = computeRmsLevel(rawSamples);
          if (!activeSourcesRef.current.size) {
            setAudioLevel((prev) => prev * 0.45 + rms * 0.55);
          }
          const samples =
            inputCtx.sampleRate === LIVE_INPUT_SAMPLE_RATE
              ? rawSamples
              : resampleFloat32(rawSamples, inputCtx.sampleRate, LIVE_INPUT_SAMPLE_RATE);
          const pcmBytes = float32ToPcm16Bytes(samples);
          const b64 = bytesToBase64(pcmBytes);
          ws.send(JSON.stringify({ type: 'audio', audio: b64 }));
        };
      };

      ws.onmessage = (evt) => {
        let msg: { type?: string; data?: string; text?: string; message?: string; reason?: string };
        try {
          msg = JSON.parse(String(evt.data));
        } catch {
          return;
        }
        if (msg.type === 'ready') {
          setPhase('live');
          setStatusNote('Live · Listening');
          if (callTimerRef.current !== null) window.clearInterval(callTimerRef.current);
          const startedAt = Date.now();
          callTimerRef.current = window.setInterval(() => {
            setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
          }, 1000);
          if (opts?.enableCamera) {
            navigator.mediaDevices
              .getUserMedia({ video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
              .then((camStream) => startFramePump(camStream, 'camera'))
              .catch(() => setErrorMsg('Camera permission denied. Voice call remains active.'));
          }
        } else if (msg.type === 'audio' && msg.data) {
          playPcmChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          clearScheduledAudio();
        } else if (msg.type === 'input_transcript' && msg.text) {
          appendTranscript('user', msg.text);
          setLiveAiCaption('');
        } else if (msg.type === 'output_transcript' && msg.text) {
          appendTranscript('assistant', msg.text);
        } else if (msg.type === 'error') {
          const errText = msg.message || 'Live call error.';
          setErrorMsg(errText);
          setPhase('error');
          setStatusNote('Call failed');
          teardownCall({ keepError: true });
        } else if (msg.type === 'closed') {
          teardownCall({ nextStatus: msg.reason || 'Call ended' });
        }
      };

      ws.onerror = () => {
        setErrorMsg('Unable to open Live Call WebSocket. Check your Gateway connection and GEMINI_API_KEY.');
        setPhase('error');
        setStatusNote('Connection failed');
        teardownCall({ keepError: true });
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
          setPhase((curr) => (curr === 'error' ? 'error' : 'idle'));
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow mic access in your browser/app settings.'
            : err.message
          : 'Failed to start call.';
      setErrorMsg(msg);
      setPhase('error');
      setStatusNote('Permission or setup failed');
      teardownCall({ keepError: true });
    }
  }, [appendTranscript, clearScheduledAudio, facingMode, language, playPcmChunk, startFramePump, teardownCall, voice]);

  const toggleCamera = useCallback(async () => {
    if (phase !== 'live') {
      await startCall({ enableCamera: true });
      return;
    }
    if (cameraOnRef.current) {
      stopVideoStream();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      startFramePump(stream, 'camera');
      setErrorMsg(null);
    } catch {
      setErrorMsg('Could not access camera. Check camera permission.');
    }
  }, [facingMode, phase, startCall, startFramePump, stopVideoStream]);

  const flipCamera = useCallback(async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (!cameraOnRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      startFramePump(stream, 'camera');
    } catch {
      setErrorMsg('Could not switch camera lens.');
    }
  }, [facingMode, startFramePump]);

  const toggleScreenShare = useCallback(async () => {
    if (!canShareScreen || phase !== 'live') return;
    if (screenOnRef.current) {
      stopVideoStream();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      startFramePump(stream, 'screen');
      setErrorMsg(null);
    } catch {
      // user cancelled share sheet
    }
  }, [canShareScreen, phase, startFramePump, stopVideoStream]);

  const isCallActive = phase === 'live' || phase === 'connecting';
  const ringScale = 1 + audioLevel * 0.28;
  const ringOpacity = phase === 'live' ? 0.25 + audioLevel * 0.55 : 0.14;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--rq-bg)]">
      <ScreenTopBar
        title="Call"
        subtitle={
          phase === 'live'
            ? `Gemini Live · ${formatCallDuration(elapsedSec)} · ${voice}`
            : 'Gemini Live voice & camera'
        }
        actions={
          <button
            type="button"
            onClick={() => setShowTranscript((v) => !v)}
            aria-label="Toggle call transcript"
            className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
              showTranscript
                ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)]'
            }`}
          >
            <ScrollText className="w-4 h-4" />
            <span className="hidden sm:inline">Transcript</span>
          </button>
        }
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Main Call Stage */}
        <div className="flex-1 flex flex-col items-center justify-between min-h-0 min-w-0 p-4 sm:p-6 relative overflow-hidden">
          {/* Self camera / screen preview (PiP) */}
          <div
            className={`absolute top-4 right-4 z-20 rounded-2xl overflow-hidden border border-[var(--rq-outline-variant)] bg-black shadow-xl transition-all ${
              cameraOn || screenOn ? 'w-28 h-40 sm:w-44 sm:h-56 opacity-100' : 'w-0 h-0 opacity-0 pointer-events-none'
            }`}
          >
            <video
              ref={videoElRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraOn && facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />
            {cameraOn && (
              <button
                type="button"
                onClick={flipCamera}
                aria-label="Flip camera"
                className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-black/65 text-white flex items-center justify-center border border-white/15"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Error banner */}
          <div className="w-full max-w-lg z-10 min-h-[28px] flex justify-center">
            {errorMsg && (
              <div className="w-full px-3.5 py-2 rounded-xl border border-[var(--rq-error)]/40 bg-[var(--rq-surface-container)] text-xs text-[var(--rq-error)] flex items-start justify-between gap-2 [overflow-wrap:anywhere]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Dismiss error"
                  className="shrink-0 opacity-80 hover:opacity-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Center Voice-Reactive Red Queen Avatar */}
          <div className="flex flex-col items-center justify-center gap-6 my-auto">
            <div className="relative flex items-center justify-center w-48 h-48 sm:w-56 sm:h-56">
              {/* Outer audio pulse ring */}
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full transition-transform duration-100"
                style={{
                  transform: `scale(${ringScale})`,
                  background: `radial-gradient(circle, rgba(153,0,0,${ringOpacity}) 0%, rgba(153,0,0,0) 70%)`,
                }}
              />
              <div
                aria-hidden="true"
                className={`absolute inset-4 rounded-full border transition-all duration-150 ${
                  aiSpeaking
                    ? 'border-[#FF6B6B]/65 scale-105'
                    : phase === 'live'
                      ? 'border-[#990000]/55'
                      : 'border-[var(--rq-outline-variant)]'
                }`}
              />
              <img
                src="/red-queen-icon.png"
                alt="Red Queen"
                className={`relative z-10 w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover border shadow-2xl transition-transform duration-150 ${
                  aiSpeaking
                    ? 'border-[#FFB4AB]/50 scale-105'
                    : 'border-[rgba(255,180,171,0.2)]'
                }`}
              />
            </div>

            <div className="text-center space-y-1">
              <h2 className="font-display text-xl font-semibold text-[var(--rq-on-surface)]">
                Red Queen
              </h2>
              <p className="text-xs text-[var(--rq-on-surface-variant)] tabular-nums">
                {phase === 'live'
                  ? `${aiSpeaking ? 'Speaking' : micMuted ? 'Mic muted' : 'Listening'}${cameraOn ? ' · Camera on' : screenOn ? ' · Sharing screen' : ''} · ${formatCallDuration(elapsedSec)}`
                  : statusNote}
              </p>
            </div>

            {/* Voice & Language selectors when idle */}
            {!isCallActive && (
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <div className="relative">
                  <select
                    aria-label="Select call voice"
                    value={voice}
                    onChange={(e) => setVoice(e.target.value as LiveVoiceName)}
                    className="h-10 pl-3.5 pr-9 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-xs text-[var(--rq-on-surface)] appearance-none focus:outline-none focus:border-[var(--rq-primary)]"
                  >
                    {LIVE_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--rq-on-surface-variant)] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
                <div className="relative">
                  <select
                    aria-label="Select call language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as 'auto' | 'id' | 'en')}
                    className="h-10 pl-3.5 pr-9 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-xs text-[var(--rq-on-surface)] appearance-none focus:outline-none focus:border-[var(--rq-primary)]"
                  >
                    <option value="auto">Auto (ID / EN)</option>
                    <option value="id">Bahasa Indonesia</option>
                    <option value="en">English</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--rq-on-surface-variant)] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            )}
          </div>

          {/* Live Captions + Controls */}
          <div className="w-full max-w-xl flex flex-col items-center gap-4 z-10">
            {showCaptions && phase === 'live' && (liveUserCaption || liveAiCaption) && (
              <div className="w-full px-4 py-2.5 rounded-2xl bg-[var(--rq-surface-container)]/90 border border-[var(--rq-outline-variant)] text-center space-y-1 max-h-24 overflow-y-auto [overflow-wrap:anywhere]">
                {liveUserCaption && (
                  <p className="text-[11px] text-[var(--rq-on-surface-variant)]">{liveUserCaption}</p>
                )}
                {liveAiCaption && (
                  <p className="text-xs text-[var(--rq-on-surface)] font-medium">{liveAiCaption}</p>
                )}
              </div>
            )}

            <div className="flex items-center justify-center gap-3 sm:gap-4 flex-wrap">
              <button
                type="button"
                disabled={!isCallActive}
                onClick={() => setMicMuted((m) => !m)}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`w-13 h-13 rounded-full border flex items-center justify-center transition-colors disabled:opacity-40 ${
                  micMuted
                    ? 'bg-[var(--rq-surface-highest)] border-[var(--rq-error)] text-[var(--rq-error)]'
                    : 'bg-[var(--rq-surface-container)] border-[var(--rq-outline-variant)] text-[var(--rq-on-surface)] hover:bg-[var(--rq-surface-high)]'
                }`}
              >
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                disabled={phase === 'connecting'}
                onClick={toggleCamera}
                aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
                className={`w-13 h-13 rounded-full border flex items-center justify-center transition-colors disabled:opacity-40 ${
                  cameraOn
                    ? 'bg-[var(--rq-primary-container)] border-[var(--rq-primary)] text-[var(--rq-on-primary-container)]'
                    : 'bg-[var(--rq-surface-container)] border-[var(--rq-outline-variant)] text-[var(--rq-on-surface)] hover:bg-[var(--rq-surface-high)]'
                }`}
              >
                {cameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
              </button>

              {isCallActive ? (
                <button
                  type="button"
                  onClick={() => teardownCall({ nextStatus: 'Call ended' })}
                  aria-label="End call"
                  className="w-16 h-14 rounded-full bg-[#B91C1C] hover:bg-[#DC2626] text-white flex items-center justify-center shadow-lg transition-colors"
                >
                  <PhoneOff className="w-6 h-6" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startCall()}
                  aria-label="Start call"
                  className="h-14 px-7 rounded-full bg-[#990000] hover:bg-[#B00000] text-[#F5FAFC] flex items-center justify-center gap-2.5 text-sm font-semibold shadow-lg transition-colors"
                >
                  <Phone className="w-5 h-5" />
                  <span>Start Call</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowCaptions((c) => !c)}
                aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
                className={`w-13 h-13 rounded-full border flex items-center justify-center transition-colors ${
                  showCaptions
                    ? 'bg-[var(--rq-surface-high)] border-[var(--rq-primary)] text-[var(--rq-primary)]'
                    : 'bg-[var(--rq-surface-container)] border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                }`}
              >
                <Captions className="w-5 h-5" />
              </button>

              {canShareScreen && (
                <button
                  type="button"
                  disabled={phase !== 'live'}
                  onClick={toggleScreenShare}
                  aria-label={screenOn ? 'Stop screen share' : 'Share screen'}
                  className={`hidden sm:flex w-13 h-13 rounded-full border items-center justify-center transition-colors disabled:opacity-40 ${
                    screenOn
                      ? 'bg-[var(--rq-primary-container)] border-[var(--rq-primary)] text-[var(--rq-on-primary-container)]'
                      : 'bg-[var(--rq-surface-container)] border-[var(--rq-outline-variant)] text-[var(--rq-on-surface)] hover:bg-[var(--rq-surface-high)]'
                  }`}
                >
                  <MonitorUp className="w-5 h-5" />
                </button>
              )}
            </div>

            <p className="text-[11px] text-[var(--rq-on-surface-variant)] text-center">
              Camera frames are sent at ~1 fps only while Camera is enabled. Uses Gemini Live via server proxy.
            </p>
          </div>
        </div>

        {/* Optional Live Transcript Drawer */}
        {showTranscript && (
          <>
            <button
              type="button"
              aria-label="Close transcript backdrop"
              onClick={() => setShowTranscript(false)}
              className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[1px] lg:hidden"
            />
            <aside className="fixed inset-y-0 right-0 z-40 w-[85vw] max-w-xs lg:static lg:w-80 lg:max-w-none border-l border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex flex-col shadow-2xl lg:shadow-none">
              <div className="shrink-0 h-14 px-4 border-b border-[var(--rq-outline-variant)] flex items-center justify-between">
                <span className="text-xs font-semibold">Live Transcript</span>
              <button
                type="button"
                onClick={() => setShowTranscript(false)}
                aria-label="Close transcript"
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
              {transcript.length === 0 ? (
                <p className="text-[var(--rq-on-surface-variant)] text-center py-8">
                  Transcript lines will appear here during your call.
                </p>
              ) : (
                transcript.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl px-3 py-2 space-y-0.5 [overflow-wrap:anywhere] ${
                      item.role === 'user'
                        ? 'bg-[var(--rq-primary-container)]/35 text-[var(--rq-on-surface)] ml-4'
                        : 'bg-[var(--rq-surface-container)] text-[var(--rq-on-surface)] mr-4'
                    }`}
                  >
                    <div className="text-[10px] font-semibold text-[var(--rq-on-surface-variant)]">
                      {item.role === 'user' ? 'You' : 'Red Queen'}
                    </div>
                    <p className="leading-relaxed">{item.text}</p>
                  </div>
                ))
              )}
            </div>
            </aside>
          </>
        )}
      </div>
    </div>
  );
};
