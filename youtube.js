
/* ShortsForge YouTube to Shorts integration */
(() => {
  "use strict";

  const API_BASE = "https://shortsforge-6e81.onrender.com";
  const $ = (id) => document.getElementById(id);

  function status(message, error = false) {
    const el = $("ytStatus");
    if (el) {
      el.textContent = message;
      el.style.color = error ? "#fca5a5" : "#86efac";
    }
  }

  async function createShorts() {
    const url = $("ytUrl").value.trim();
    const duration = Number($("ytDuration").value);
    const count = Number($("ytCount").value);
    const button = $("ytCreateBtn");

    if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
      status("Please enter a valid YouTube URL.", true);
      return;
    }

    button.disabled = true;
    status("Processing video. Please wait and keep this page open...");

    $("ytResults").replaceChildren();

    try {
      const response = await fetch(`${API_BASE}/clip`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          url: url,
          duration: duration,
          count: count
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.detail || `Server error: ${response.status}`
        );
      }

      const clips = data.clips || [];

      if (!clips.length) {
        throw new Error(data.message || "No clips were returned.");
      }

      const results = $("ytResults");

      clips.forEach((clip, index) => {
        const row = document.createElement("div");
        row.className = "yt-result";

        const label = document.createElement("span");
        label.textContent =
          `${clip.name || `Short ${index + 1}`} — ${clip.duration}s`;

        const link = document.createElement("a");
        link.href = `${API_BASE}${clip.download_url}`;
        link.textContent = "Download MP4";
        link.className = "btn btn-primary btn-sm";
        link.download = `shortsforge-short-${index + 1}.mp4`;
        link.target = "_blank";
        link.rel = "noopener";

        row.append(label, link);
        results.append(row);
      });

      status(`Success! ${clips.length} Shorts created. Download them below.`);

    } catch (error) {
      status(error.message || "Video processing failed.", true);
    } finally {
      button.disabled = false;
    }
  }

  function mount() {
    const host =
      $("panel-export") ||
      document.querySelector(".editor-col");

    if (!host || $("youtubeImportCard")) return;

    const card = document.createElement("section");
    card.id = "youtubeImportCard";
    card.className = "card";
    card.style.marginTop = "14px";

    card.innerHTML = `
      <div class="card-header">
        <span class="card-title">YouTube Long Video → Shorts</span>
        <span class="badge">Online</span>
      </div>

      <p class="field-label">
        Paste a YouTube video link that you own or are authorized to edit.
      </p>

      <div class="field">
        <label class="field-label" for="ytUrl">YouTube video URL</label>
        <input
          id="ytUrl"
          class="input"
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
        >
      </div>

      <div class="grid-2">
        <div class="field">
          <label class="field-label" for="ytDuration">Clip length</label>
          <select id="ytDuration">
            <option value="20">20 seconds</option>
            <option value="30" selected>30 seconds</option>
            <option value="45">45 seconds</option>
            <option value="60">60 seconds</option>
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="ytCount">Number of clips</label>
          <select id="ytCount">
            <option value="3">3 clips</option>
            <option value="5" selected>5 clips</option>
            <option value="8">8 clips</option>
            <option value="10">10 clips</option>
          </select>
        </div>
      </div>

      <button
        id="ytCreateBtn"
        class="btn btn-primary"
        type="button"
        style="width:100%"
      >
        Create Shorts
      </button>

      <p
        id="ytStatus"
        class="field-label"
        role="status"
        aria-live="polite"
      >
        Ready. Paste your video URL to begin.
      </p>

      <div id="ytResults" class="captions-list"></div>

      <p class="field-label">
        Clips are evenly spaced. Processing requires an internet connection.
        Download your clips promptly because temporary server storage is used.
      </p>
    `;

    host.append(card);
    $("ytCreateBtn").addEventListener("click", createShorts);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
