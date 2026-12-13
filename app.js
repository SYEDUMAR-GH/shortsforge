(() => {
  'use strict';

  const ASPECT_SIZES = { '9:16': [720, 1280], '1:1': [1080, 1080], '4:5': [1080, 1350], '16:9': [1280, 720] };
  const COLOR_PRESETS = {
    normal: { brightness: 100, contrast: 100, saturation: 100 },
    punchy: { brightness: 105, contrast: 118, saturation: 130 },
    cinema: { brightness: 96, contrast: 114, saturation: 85 },
    warm: { brightness: 104, contrast: 105, saturation: 122 },
    bw: { brightness: 102, contrast: 115, saturation: 0 }
  };

  const state = {
    clips: [], selectedClipId: null, playhead: 0, isPlaying: false, safeZone: true,
    aspect: '9:16', bgBlur: true, bgBlurPx: 18, brightness: 100, contrast: 100, saturation: 100,
    muteAudio: false, volume: 100, speed: 1.0, voicePreset: 'natural', pitch: 0,
    captions: [], isExporting: false, cancelExport: false, deferredInstallPrompt: null, supportedMime: ''
  };

  const $ = (id) => document.getElementById(id);
  const stageCanvas = $('stageCanvas');
  const stageCtx = stageCanvas.getContext('2d');
  const playerVideo = $('playerVideo');
  const videoInput = $('videoInput');

  let toastTimer = null;
  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  function formatTime(sec) {
    const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  }

  const clipDuration = (c) => Math.max(0.1, (c.end ?? c.duration) - (c.start ?? 0));
  const totalDuration = () => state.clips.reduce((sum, c) => sum + clipDuration(c), 0);
  const selectedClip = () => state.clips.find((c) => c.id === state.selectedClipId) || null;

  function locateTime(t) {
    let cursor = 0;
    for (let i = 0; i < state.clips.length; i++) {
      const clip = state.clips[i];
      const dur = clipDuration(clip);
      if (t <= cursor + dur || i === state.clips.length - 1) {
        return { clip, index: i, sourceTime: (clip.start ?? 0) + Math.max(0, Math.min(dur, t - cursor)) };
      }
      cursor += dur;
    }
    return null;
  }

  let audioCtx = null, highpass = null, lowpass = null, delayNode = null, echoGain = null, masterGain = null;

  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(playerVideo);
      highpass = audioCtx.createBiquadFilter(); highpass.type = 'highpass';
      lowpass = audioCtx.createBiquadFilter(); lowpass.type = 'lowpass';
      delayNode = audioCtx.createDelay(1.0); delayNode.delayTime.value = 0.14;
      echoGain = audioCtx.createGain(); echoGain.gain.value = 0;
      masterGain = audioCtx.createGain();
      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(masterGain);
      lowpass.connect(delayNode);
      delayNode.connect(echoGain);
      echoGain.connect(masterGain);
      masterGain.connect(audioCtx.destination);
      applyAudioSettings();
    } catch (_) {}
  }

  function applyAudioSettings() {
    playerVideo.muted = state.muteAudio;
    const pitchMult = Math.pow(2, state.pitch / 12);
    if ('preservesPitch' in playerVideo) playerVideo.preservesPitch = state.pitch === 0;
    playerVideo.playbackRate = Math.max(0.25, Math.min(3.0, state.speed * pitchMult));
    if (!audioCtx || !masterGain) return;

    let hp = 20, lp = 20000, echo = 0, boost = 1;
    if (state.voicePreset === 'chipmunk') { hp = 350; boost = 1.1; }
    else if (state.voicePreset === 'deep') { lp = 950; boost = 1.2; }
    else if (state.voicePreset === 'telephone') { hp = 500; lp = 2600; boost = 1.15; }
    else if (state.voicePreset === 'echo') { echo = 0.35; }

    const now = audioCtx.currentTime;
    highpass.frequency.setTargetAtTime(hp, now, 0.03);
    lowpass.frequency.setTargetAtTime(lp, now, 0.03);
    echoGain.gain.setTargetAtTime(echo, now, 0.03);
    masterGain.gain.setTargetAtTime(state.muteAudio ? 0 : (state.volume / 100) * boost, now, 0.03);
  }

  const filterCss = () => `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;

  function drawScene(ctx, w, h, t) {
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, w, h);

    const loc = locateTime(t);
    const vw = playerVideo.videoWidth, vh = playerVideo.videoHeight;
    if (loc && vw > 0 && vh > 0 && playerVideo.readyState >= 2) {
      if (state.bgBlur) {
        ctx.save();
        const bgScale = Math.max(w / vw, h / vh);
        ctx.filter = `blur(${state.bgBlurPx}px) ${filterCss()}`;
        ctx.drawImage(playerVideo, (w - vw * bgScale) / 2, (h - vh * bgScale) / 2, vw * bgScale, vh * bgScale);
        ctx.restore();
      }
      ctx.save();
      const fgScale = Math.min(w / vw, h / vh);
      ctx.filter = filterCss();
      ctx.drawImage(playerVideo, (w - vw * fgScale) / 2, (h - vh * fgScale) / 2, vw * fgScale, vh * fgScale);
      ctx.restore();
    }

    for (const cap of state.captions.filter((c) => t >= c.start && t <= c.end)) {
      const lines = String(cap.text || '').split('\n');
      const fontSize = Math.round((cap.size || 42) * (w / 720));
      const lineHeight = fontSize * 1.25;
      const blockHeight = lines.length * lineHeight;
      let centerY = cap.pos === 'top' ? h * 0.14 + blockHeight / 2 : cap.pos === 'center' ? h * 0.5 : h * 0.78;

      ctx.font = `700 ${fontSize}px system-ui, -apple-system, 'Noto Sans', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      lines.forEach((line, idx) => {
        if (!line.trim()) return;
        const y = centerY - blockHeight / 2 + lineHeight * (idx + 0.5);
        const bw = ctx.measureText(line).width + fontSize * 0.9;
        const bh = lineHeight * 0.9;
        ctx.fillStyle = cap.bg || '#09090d';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect((w - bw) / 2, y - bh / 2, bw, bh, 10);
        else ctx.rect((w - bw) / 2, y - bh / 2, bw, bh);
        ctx.fill();
        ctx.fillStyle = cap.color || '#ffffff';
        ctx.fillText(line, w / 2, y + 1);
      });
    }
    ctx.restore();
  }

  function renderPreview() {
    drawScene(stageCtx, stageCanvas.width, stageCanvas.height, state.playhead);
    updateControlsUI();
  }

  function syncVideo() {
    const total = totalDuration();
    if (!state.clips.length || total <= 0) {
      $('emptyStagePrompt').classList.remove('hidden');
      return;
    }
    $('emptyStagePrompt').classList.add('hidden');
    state.playhead = Math.max(0, Math.min(total, state.playhead));
    const loc = locateTime(state.playhead);
    if (!loc) return;
    if (!state.selectedClipId) state.selectedClipId = loc.clip.id;
    if (playerVideo.src !== loc.clip.url) {
      playerVideo.src = loc.clip.url;
      playerVideo.currentTime = loc.sourceTime;
    } else if (!state.isPlaying && Math.abs(playerVideo.currentTime - loc.sourceTime) > 0.15) {
      try { playerVideo.currentTime = loc.sourceTime; } catch (_) {}
    }
    applyAudioSettings();
  }

  function updateControlsUI() {
    const total = totalDuration();
    $('timeDisplay').textContent = `${formatTime(state.playhead)} / ${formatTime(total)}`;
    $('clipCountLabel').textContent = `${state.clips.length} ${state.clips.length === 1 ? 'clip' : 'clips'}`;

    const sel = selectedClip();
    const selIdx = sel ? state.clips.findIndex((c) => c.id === sel.id) : -1;
    $('setStartBtn').disabled = !sel;
    $('setEndBtn').disabled = !sel;
    $('splitBtn').disabled = !sel;
    $('deleteClipBtn').disabled = !sel;
    $('moveLeftBtn').disabled = selIdx <= 0;
    $('moveRightBtn').disabled = selIdx < 0 || selIdx >= state.clips.length - 1;

    if (sel) {
      $('trimFinetune').classList.remove('hidden');
      $('trimStartRange').max = Math.max(0.1, (sel.end ?? sel.duration) - 0.1).toFixed(1);
      $('trimStartRange').value = (sel.start ?? 0).toFixed(1);
      $('trimStartVal').textContent = `${(sel.start ?? 0).toFixed(1)}s`;
      $('trimEndRange').min = Math.min(sel.duration, (sel.start ?? 0) + 0.1).toFixed(1);
      $('trimEndRange').max = sel.duration.toFixed(1);
      $('trimEndRange').value = (sel.end ?? sel.duration).toFixed(1);
      $('trimEndVal').textContent = `${(sel.end ?? sel.duration).toFixed(1)}s`;
    } else {
      $('trimFinetune').classList.add('hidden');
    }

    if (!state.clips.length || total <= 0) {
      $('playheadNeedle').style.left = '8px';
      return;
    }
    const usable = Math.max($('timelineTrack').scrollWidth, $('timelineScroll').clientWidth - 16);
    $('playheadNeedle').style.left = `${8 + Math.max(0, Math.min(1, state.playhead / total)) * usable}px`;
  }

  function renderTimeline() {
    const track = $('timelineTrack');
    if (!state.clips.length) {
      track.innerHTML = '<div class="timeline-empty">Tap "+ Add Video" to load local clips</div>';
      updateControlsUI();
      return;
    }
    const total = Math.max(1, totalDuration());
    track.innerHTML = '';
    state.clips.forEach((clip) => {
      const dur = clipDuration(clip);
      const el = document.createElement('div');
      el.className = 'clip-block' + (clip.id === state.selectedClipId ? ' selected' : '');
      el.style.flex = `${Math.max(12, (dur / total) * 100)} 0 58px`;
      el.innerHTML = `<div class="clip-name"></div><div class="clip-dur">${dur.toFixed(1)}s</div>`;
      el.firstChild.textContent = clip.name;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedClipId = clip.id;
        let pos = 0;
        for (const c of state.clips) { if (c.id === clip.id) break; pos += clipDuration(c); }
        state.playhead = pos;
        syncVideo();
        renderTimeline();
        renderPreview();
      });
      track.appendChild(el);
    });
    updateControlsUI();
  }

  function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|3gp)$/i.test(f.name));
    if (!files.length) return showToast('Select a valid video file');
    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.src = url;
      probe.onloadedmetadata = () => {
        const duration = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 5;
        const clip = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: file.name, url, duration, start: 0, end: duration };
        const first = state.clips.length === 0;
        state.clips.push(clip);
        if (!state.selectedClipId) state.selectedClipId = clip.id;
        if (first) syncVideo();
        renderTimeline();
        renderPreview();
        showToast(`Loaded "${file.name}"`);
      };
      probe.onerror = () => { URL.revokeObjectURL(url); showToast(`Could not load "${file.name}"`); };
    });
  }

  let lastStamp = 0;
  function tickPlayback(now) {
    if (!state.isPlaying) return;
    const dt = lastStamp ? (now - lastStamp) / 1000 : 0;
    lastStamp = now;
    const total = totalDuration();
    if (!state.clips.length || total <= 0) return pauseVideo();
    state.playhead += dt * state.speed;
    if (state.playhead >= total) {
      state.playhead = 0;
      syncVideo();
    } else {
      const loc = locateTime(state.playhead);
      if (loc && playerVideo.src !== loc.clip.url) {
        playerVideo.src = loc.clip.url;
        playerVideo.currentTime = loc.sourceTime;
        playerVideo.play().catch(() => {});
      }
    }
    renderPreview();
    requestAnimationFrame(tickPlayback);
  }

  function playVideo() {
    if (!state.clips.length) return videoInput.click();
    ensureAudio();
    syncVideo();
    state.isPlaying = true;
    lastStamp = performance.now();
    $('playPauseBtn').textContent = '⏸ Pause';
    playerVideo.play().catch(() => {});
    requestAnimationFrame(tickPlayback);
  }

  function pauseVideo() {
    state.isPlaying = false;
    lastStamp = 0;
    $('playPauseBtn').textContent = '▶ Play';
    playerVideo.pause();
    renderPreview();
  }

  function renderCaptions() {
    const list = $('captionsList');
    if (!state.captions.length) {
      list.innerHTML = '<div class="field-label">No captions added yet.</div>';
      return;
    }
    list.innerHTML = '';
    state.captions.forEach((cap) => {
      const row = document.createElement('div');
      row.className = 'caption-item';
      const meta = document.createElement('div');
      meta.className = 'caption-meta';
      const title = document.createElement('div');
      title.className = 'caption-text-preview';
      title.textContent = cap.text;
      const sub = document.createElement('div');
      sub.className = 'caption-time-preview';
      sub.textContent = `${cap.start.toFixed(1)}s – ${cap.end.toFixed(1)}s • ${cap.pos}`;
      meta.append(title, sub);
      meta.addEventListener('click', () => { state.playhead = cap.start; syncVideo(); renderPreview(); });

      const del = document.createElement('button');
      del.className = 'btn btn-sm';
      del.type = 'button';
      del.textContent = '✕';
      del.addEventListener('click', () => {
        state.captions = state.captions.filter((item) => item.id !== cap.id);
        renderCaptions();
        renderPreview();
      });
      row.append(meta, del);
      list.appendChild(row);
    });
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }

  async function runExport() {
    if (state.isExporting) return;
    const total = totalDuration();
    if (!state.clips.length || total <= 0) return showToast('Add at least one clip first');
    if (!state.supportedMime) return showToast('MediaRecorder not supported in this browser');

    pauseVideo();
    ensureAudio();
    state.isExporting = true;
    state.cancelExport = false;

    const [w, h] = ($('exportResSelect').value || '720x1280').split('x').map(Number);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext('2d');
    const stream = outCanvas.captureStream(30);

    if (audioCtx && masterGain && !state.muteAudio) {
      try {
        const dest = audioCtx.createMediaStreamDestination();
        masterGain.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (_) {}
    }

    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: state.supportedMime });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    $('startExportBtn').disabled = true;
    $('cancelExportBtn').classList.remove('hidden');
    $('exportResultBox').classList.add('hidden');
    $('exportProgressBar').style.width = '0%';
    $('exportStatusText').textContent = 'Rendering…';

    recorder.start(250);
    const wallStart = performance.now();
    const expectedWallSec = total / state.speed;

    await new Promise((resolve) => {
      function frame(now) {
        if (state.cancelExport) return resolve();
        const elapsed = (now - wallStart) / 1000;
        const pos = Math.min(total, elapsed * state.speed);
        const pct = Math.min(100, (pos / total) * 100);
        $('exportProgressBar').style.width = `${pct.toFixed(1)}%`;
        $('exportStatusText').textContent = `Rendering… ${pct.toFixed(0)}% (${formatTime(pos)} / ${formatTime(total)})`;

        const loc = locateTime(pos);
        if (loc && playerVideo.src !== loc.clip.url) {
          playerVideo.src = loc.clip.url;
          playerVideo.currentTime = loc.sourceTime;
          playerVideo.play().catch(() => {});
        } else if (playerVideo.paused && !state.muteAudio) {
          playerVideo.play().catch(() => {});
        }
        drawScene(outCtx, w, h, pos);
        if (pos >= total || elapsed >= expectedWallSec + 0.5) return resolve();
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });

    playerVideo.pause();
    await new Promise((resolve) => {
      recorder.onstop = resolve;
      if (recorder.state !== 'inactive') recorder.stop();
      else resolve();
    });

    state.isExporting = false;
    $('startExportBtn').disabled = false;
    $('cancelExportBtn').classList.add('hidden');

    if (state.cancelExport || !chunks.length) {
      $('exportStatusText').textContent = 'Export cancelled.';
      $('exportProgressBar').style.width = '0%';
      return;
    }

    const ext = state.supportedMime.includes('mp4') ? 'mp4' : 'webm';
    const url = URL.createObjectURL(new Blob(chunks, { type: state.supportedMime }));
    $('exportedPreviewVideo').src = url;
    $('downloadExportLink').href = url;
    $('downloadExportLink').download = `shortsforge.${ext}`;
    $('exportResultBox').classList.remove('hidden');
    $('exportProgressBar').style.width = '100%';
    $('exportStatusText').textContent = `Done (${ext.toUpperCase()})!`;
    showToast('Video exported');
  }

  function setAspect(key) {
    state.aspect = key;
    const [w, h] = ASPECT_SIZES[key] || ASPECT_SIZES['9:16'];
    stageCanvas.width = w;
    stageCanvas.height = h;
    document.querySelectorAll('[data-aspect]').forEach((b) => b.classList.toggle('active', b.dataset.aspect === key));
    renderPreview();
  }

  function syncFilterInputs() {
    $('brightnessRange').value = state.brightness;
    $('contrastRange').value = state.contrast;
    $('saturationRange').value = state.saturation;
    $('brightnessVal').textContent = `${state.brightness}%`;
    $('contrastVal').textContent = `${state.contrast}%`;
    $('saturationVal').textContent = `${state.saturation}%`;
  }

  function bindUI() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
      });
    });

    $('headerExportBtn').addEventListener('click', () => {
      document.querySelector('.tab-btn[data-tab="export"]').click();
      $('panel-export').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    $('emptyLoadBtn').addEventListener('click', (e) => { e.stopPropagation(); videoInput.click(); });
    $('emptyStagePrompt').addEventListener('click', () => videoInput.click());
    $('addClipBtn').addEventListener('click', () => videoInput.click());
    videoInput.addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });

    $('playPauseBtn').addEventListener('click', () => (state.isPlaying ? pauseVideo() : playVideo()));
    $('stepBackBtn').addEventListener('click', () => { pauseVideo(); state.playhead = Math.max(0, state.playhead - 1); syncVideo(); renderPreview(); });
    $('stepFwdBtn').addEventListener('click', () => { pauseVideo(); state.playhead = Math.min(totalDuration(), state.playhead + 1); syncVideo(); renderPreview(); });

    $('safeZoneToggleBtn').addEventListener('click', () => {
      state.safeZone = !state.safeZone;
      $('safeZoneToggleBtn').classList.toggle('active', state.safeZone);
      $('safeZoneGuide').classList.toggle('visible', state.safeZone);
    });

    $('timelineScroll').addEventListener('click', (e) => {
      const total = totalDuration();
      if (!total) return;
      const rect = $('timelineTrack').getBoundingClientRect();
      pauseVideo();
      state.playhead = (Math.max(0, Math.min(rect.width, e.clientX - rect.left)) / Math.max(1, rect.width)) * total;
      syncVideo();
      renderPreview();
    });

    $('setStartBtn').addEventListener('click', () => {
      const clip = selectedClip(), loc = locateTime(state.playhead);
      if (!clip || !loc || loc.clip.id !== clip.id) return;
      clip.start = Math.max(0, Math.min(loc.sourceTime, (clip.end ?? clip.duration) - 0.1));
      renderTimeline(); renderPreview(); showToast(`Start: ${clip.start.toFixed(1)}s`);
    });

    $('setEndBtn').addEventListener('click', () => {
      const clip = selectedClip(), loc = locateTime(state.playhead);
      if (!clip || !loc || loc.clip.id !== clip.id) return;
      clip.end = Math.min(clip.duration, Math.max(loc.sourceTime, (clip.start ?? 0) + 0.1));
      renderTimeline(); renderPreview(); showToast(`End: ${clip.end.toFixed(1)}s`);
    });

    $('trimStartRange').addEventListener('input', () => {
      const clip = selectedClip();
      if (!clip) return;
      clip.start = Math.min(parseFloat($('trimStartRange').value), (clip.end ?? clip.duration) - 0.1);
      renderTimeline(); renderPreview();
    });

    $('trimEndRange').addEventListener('input', () => {
      const clip = selectedClip();
      if (!clip) return;
      clip.end = Math.max(parseFloat($('trimEndRange').value), (clip.start ?? 0) + 0.1);
      renderTimeline(); renderPreview();
    });

    $('splitBtn').addEventListener('click', () => {
      const clip = selectedClip(), loc = locateTime(state.playhead);
      if (!clip || !loc || loc.clip.id !== clip.id) return;
      const cut = loc.sourceTime, start = clip.start ?? 0, end = clip.end ?? clip.duration;
      if (cut <= start + 0.15 || cut >= end - 0.15) return showToast('Move playhead inside the clip first');
      const rightClip = { ...clip, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, start: cut, end };
      clip.end = cut;
      state.clips.splice(state.clips.findIndex((c) => c.id === clip.id) + 1, 0, rightClip);
      renderTimeline(); renderPreview(); showToast('Clip split');
    });

    $('moveLeftBtn').addEventListener('click', () => {
      const idx = state.clips.findIndex((c) => c.id === state.selectedClipId);
      if (idx > 0) { const [item] = state.clips.splice(idx, 1); state.clips.splice(idx - 1, 0, item); renderTimeline(); renderPreview(); }
    });

    $('moveRightBtn').addEventListener('click', () => {
      const idx = state.clips.findIndex((c) => c.id === state.selectedClipId);
      if (idx >= 0 && idx < state.clips.length - 1) { const [item] = state.clips.splice(idx, 1); state.clips.splice(idx + 1, 0, item); renderTimeline(); renderPreview(); }
    });

    $('deleteClipBtn').addEventListener('click', () => {
      const idx = state.clips.findIndex((c) => c.id === state.selectedClipId);
      if (idx < 0) return;
      const [removed] = state.clips.splice(idx, 1);
      if (removed?.url) URL.revokeObjectURL(removed.url);
      state.selectedClipId = state.clips[Math.min(idx, state.clips.length - 1)]?.id || null;
      state.playhead = 0;
      syncVideo(); renderTimeline(); renderPreview(); showToast('Clip deleted');
    });

    document.querySelectorAll('[data-aspect]').forEach((b) => b.addEventListener('click', () => setAspect(b.dataset.aspect)));
    $('bgBlurToggle').addEventListener('change', (e) => { state.bgBlur = e.target.checked; renderPreview(); });
    $('bgBlurRange').addEventListener('input', (e) => { state.bgBlurPx = Number(e.target.value); $('bgBlurVal').textContent = `${state.bgBlurPx}px`; renderPreview(); });
    $('brightnessRange').addEventListener('input', (e) => { state.brightness = Number(e.target.value); syncFilterInputs(); renderPreview(); });
    $('contrastRange').addEventListener('input', (e) => { state.contrast = Number(e.target.value); syncFilterInputs(); renderPreview(); });
    $('saturationRange').addEventListener('input', (e) => { state.saturation = Number(e.target.value); syncFilterInputs(); renderPreview(); });

    document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const p = COLOR_PRESETS[b.dataset.preset] || COLOR_PRESETS.normal;
      Object.assign(state, p);
      syncFilterInputs(); renderPreview();
    }));

    $('resetLookBtn').addEventListener('click', () => {
      setAspect('9:16');
      Object.assign(state, { bgBlur: true, bgBlurPx: 18, brightness: 100, contrast: 100, saturation: 100 });
      $('bgBlurToggle').checked = true; $('bgBlurRange').value = 18; $('bgBlurVal').textContent = '18px';
      syncFilterInputs(); renderPreview();
    });

    $('muteAudioToggle').addEventListener('change', (e) => { state.muteAudio = e.target.checked; applyAudioSettings(); });
    $('volumeRange').addEventListener('input', (e) => { state.volume = Number(e.target.value); $('volumeVal').textContent = `${state.volume}%`; applyAudioSettings(); });
    $('speedRange').addEventListener('input', (e) => { state.speed = Number(e.target.value); $('speedVal').textContent = `${state.speed.toFixed(2).replace(/\.00$/, '.0')}x`; applyAudioSettings(); });
    $('voicePresetSelect').addEventListener('change', (e) => {
      state.voicePreset = e.target.value;
      state.pitch = state.voicePreset === 'chipmunk' ? 4 : state.voicePreset === 'deep' ? -4 : 0;
      $('pitchRange').value = state.pitch; $('pitchVal').textContent = `${state.pitch} st`;
      applyAudioSettings();
    });
    $('pitchRange').addEventListener('input', (e) => { state.pitch = Number(e.target.value); $('pitchVal').textContent = `${state.pitch} st`; applyAudioSettings(); });
    $('resetVoiceBtn').addEventListener('click', () => {
      Object.assign(state, { muteAudio: false, volume: 100, speed: 1.0, voicePreset: 'natural', pitch: 0 });
      $('muteAudioToggle').checked = false; $('volumeRange').value = 100; $('speedRange').value = 1.0;
      $('voicePresetSelect').value = 'natural'; $('pitchRange').value = 0;
      $('volumeVal').textContent = '100%'; $('speedVal').textContent = '1.0x'; $('pitchVal').textContent = '0 st';
      applyAudioSettings();
    });

    $('captionSizeRange').addEventListener('input', (e) => { $('captionSizeVal').textContent = `${e.target.value}px`; });
    $('useCurrentTimeCaptionBtn').addEventListener('click', () => {
      const t = Number(state.playhead.toFixed(1));
      $('captionStartInput').value = t;
      $('captionEndInput').value = Math.max(t + 1, Number((t + 3).toFixed(1)));
    });
    $('addCaptionBtn').addEventListener('click', () => {
      const text = $('captionTextInput').value.trim();
      if (!text) return showToast('Type caption text first');
      const start = Math.max(0, parseFloat($('captionStartInput').value) || 0);
      const end = Math.max(start + 0.2, parseFloat($('captionEndInput').value) || start + 3);
      state.captions.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text, start, end,
        pos: $('captionPosSelect').value,
        size: Number($('captionSizeRange').value) || 42,
        color: $('captionColorInput').value,
        bg: $('captionBgInput').value
      });
      $('captionTextInput').value = '';
      renderCaptions(); renderPreview(); showToast('Caption added');
    });

    $('startExportBtn').addEventListener('click', runExport);
    $('cancelExportBtn').addEventListener('click', () => { state.cancelExport = true; });
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.deferredInstallPrompt = e; });
    $('installBtn').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return showToast('Open browser menu → Add to Home screen');
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice.catch(() => {});
      state.deferredInstallPrompt = null;
    });
  }

  function boot() {
    const badge = $('codecBadge');
    try {
      state.supportedMime = pickMime();
      if (state.supportedMime.includes('mp4')) { badge.textContent = 'MP4 Ready'; badge.classList.add('mp4'); }
      else if (state.supportedMime.includes('webm')) { badge.textContent = 'WebM Ready'; badge.classList.add('webm'); }
      else { badge.textContent = 'Preview'; }
    } catch (_) { badge.textContent = 'Preview'; }

    bindUI();
    renderTimeline();
    renderCaptions();
    renderPreview();

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

      
