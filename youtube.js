/* ShortsForge YouTube importer add-on.
   Keep the existing app.js unchanged. Set API_BASE after deploying the Render backend. */
(() => {
  "use strict";
  const API_BASE = "https://YOUR-RENDER-SERVICE.onrender.com";
  const $ = (id) => document.getElementById(id);
  const status = (message, error=false) => {
    const el=$("ytStatus");
    if(el){ el.textContent=message; el.style.color=error?"#fca5a5":"#86efac"; }
  };
  async function createShorts(){
    const url=$("ytUrl").value.trim();
    const duration=Number($("ytDuration").value);
    const count=Number($("ytCount").value);
    if(!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)){
      status("Enter a valid YouTube video URL.",true); return;
    }
    if(API_BASE.includes("YOUR-RENDER-SERVICE")){
      status("Set API_BASE in youtube.js to your deployed Render URL first.",true); return;
    }
    $("ytCreateBtn").disabled=true;
    status("Processing started. Keep this page open…");
    try{
      const response=await fetch(`${API_BASE}/api/youtube-clips`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({url,clip_duration:duration,clip_count:count})
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok) throw new Error(data.detail||`Server error ${response.status}`);
      const list=$("ytResults"); list.replaceChildren();
      (data.clips||[]).forEach((clip,i)=>{
        const row=document.createElement("div"); row.className="yt-result";
        const label=document.createElement("span");
        label.textContent=`Short ${i+1} — ${clip.duration}s`;
        const link=document.createElement("a"); link.href=`${API_BASE}${clip.download_url}`;
        link.textContent="Download"; link.className="btn btn-primary btn-sm";
        link.download=`shortsforge-short-${i+1}.mp4`;
        row.append(label,link); list.append(row);
      });
      status(`Created ${(data.clips||[]).length} clips. Download each Short below.`);
    }catch(err){ status(err.message||"Could not process this video.",true); }
    finally{$("ytCreateBtn").disabled=false;}
  }
  function mount(){
    const host=$("panel-export");
    if(!host || $("youtubeImportCard")) return;
    const card=document.createElement("section");
    card.id="youtubeImportCard"; card.className="card";
    card.style.marginTop="10px";
    card.innerHTML=`
      <div class="card-header"><span class="card-title">YouTube Long Video → Shorts</span><span class="badge">Online</span></div>
      <p class="field-label">Paste a link to a video you own or are authorized to download and edit.</p>
      <div class="field"><label class="field-label" for="ytUrl">YouTube video URL</label><input id="ytUrl" class="input" type="url" placeholder="https://www.youtube.com/watch?v=..." autocomplete="url"></div>
      <div class="grid-2">
        <div class="field"><label class="field-label" for="ytDuration">Clip length</label><select id="ytDuration"><option value="20">20 seconds</option><option value="30" selected>30 seconds</option><option value="45">45 seconds</option><option value="60">60 seconds</option></select></div>
        <div class="field"><label class="field-label" for="ytCount">Number of clips</label><select id="ytCount"><option>3</option><option selected>5</option><option>8</option><option>10</option></select></div>
      </div>
      <button id="ytCreateBtn" class="btn btn-primary" type="button" style="width:100%">Create Shorts</button>
      <p id="ytStatus" class="field-label" role="status" aria-live="polite">Requires internet and the Render backend.</p>
      <div id="ytResults" class="captions-list"></div>
      <p class="field-label">Note: this first version creates evenly spaced clips. It does not yet understand speech or rank highlights with AI. Processing is online; local editing and the existing editor remain available offline.</p>`;
    host.append(card);
    $("ytCreateBtn").addEventListener("click",createShorts);
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount);
  else mount();
})();
