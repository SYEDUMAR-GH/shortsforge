
/* ShortsForge YouTube importer */
(() => {
  "use strict";

  const API_BASE = "https://shortsforge-6e81.onrender.com";

  const $ = (id) => document.getElementById(id);

  function mount() {
    if ($("youtubeImportCard")) return;

    // Prefer Export tab. If unavailable, show the card in the editor.
    const host =
      $("panel-export") ||
      document.querySelector(".editor-col");

    if (!host) return;

    const card = document.createElement("section");
    card.id = "youtubeImportCard";
    card.className = "card";
    card.style.marginTop = "10px";

    card.innerHTML = `
      <div class="card-header">
        <span class="card-title">YouTube Long Video → Shorts</span>
        <span class="badge">Online</span>
      </div>

      <p class="field-label">
        Paste a link to a video you own or are authorized to edit.
      </p>

      <div class="field">
        <label class="field-label" for="ytUrl">YouTube video URL</label>
        <input id="ytUrl" class="input" type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          autocomplete="url">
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
            <option value="3">3</option>
            <option value="5" selected>5</option>
            <option value="8">8</option>
            <option value="10">10</option>
          </select>
        </div>
      </div>

      <button id="ytCreateBtn" class="btn btn-primary"
        type="button" style="width:100%">
        Connect & Test Backend
      </button>

      <p id="ytStatus" class="field-label" role="status"
        aria-live="polite">
        Ready to connect to ShortsForge API.
      </p>

      <div id="ytResults" class="captions-list"></div>

      <p class="field-label">
        Current version: backend connection test only.
        Actual video downloading, clipping and AI highlight selection
        have not yet been implemented.
      </p>
    `;

    host.append(card);

    $("ytCreateBtn").addEventListener("click", testBackend);
  }

  async function testBackend() {
    const url = $("ytUrl").value.trim();
    const duration = Number($("ytDuration").value);
    const count = Number($("ytCount").value);
    const status = $("ytStatus");
    const button = $("ytCreateBtn");

    if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
      status.textContent = "Please enter a valid YouTube URL.";
      return;
    }

    button.disabled = true;
    status.textContent = "Connecting to Render backend...";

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

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || `Server error: ${response.status}`);
      }

      status.textContent =
        "Backend connected successfully! " +
        (data.message || "API is responding.");

    } catch (error) {
      status.textContent = "Connection error: " + error.message;
    } finally {
      button.disabled = false;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
