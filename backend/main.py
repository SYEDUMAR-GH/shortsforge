
import os
import uuid
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

app = FastAPI(title="ShortsForge API", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DOWNLOAD_DIR = Path("/tmp/shortsforge_downloads")
DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)

app.mount(
    "/downloads",
    StaticFiles(directory=str(DOWNLOAD_DIR)),
    name="downloads",
)


class ClipRequest(BaseModel):
    url: str
    count: int = Field(default=5, ge=1, le=10)
    duration: int = Field(default=30, ge=10, le=60)


def valid_youtube_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
        return host in {
            "youtube.com",
            "www.youtube.com",
            "m.youtube.com",
            "youtu.be",
            "www.youtu.be",
        }
    except Exception:
        return False


@app.get("/")
def home():
    return {"status": "ShortsForge API is running"}


@app.post("/clip")
def create_clips(data: ClipRequest):
    if not valid_youtube_url(data.url):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid YouTube video URL.",
        )

    job_id = uuid.uuid4().hex[:12]
    job_dir = Path("/tmp") / f"shortsforge_{job_id}"
    job_dir.mkdir(parents=True, exist_ok=True)

    source_file = job_dir / "source.mp4"

    try:
        # Download the video using yt-dlp.
        options = {
            "format": "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
            "outtmpl": str(source_file),
            "merge_output_format": "mp4",
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
        }

        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(data.url, download=True)
            video_duration = float(info.get("duration") or 0)

        if not source_file.exists():
            # yt-dlp may append an extension when merging.
            candidates = list(job_dir.glob("source.*"))
            if candidates:
                source_file = candidates[0]

        if not source_file.exists():
            raise RuntimeError("The downloaded video file was not found.")

        if video_duration <= 0:
            raise RuntimeError("Could not determine the video duration.")

        if video_duration < data.duration:
            raise RuntimeError(
                f"Video is only {int(video_duration)} seconds long. "
                f"Choose a shorter clip length."
            )

        available_start = max(0, video_duration - data.duration)

        if data.count == 1:
            start_times = [available_start / 2]
        else:
            start_times = [
                available_start * i / (data.count - 1)
                for i in range(data.count)
            ]

        clips = []

        for index, start in enumerate(start_times, start=1):
            filename = f"{job_id}_short_{index}.mp4"
            output_file = DOWNLOAD_DIR / filename

            command = [
                "ffmpeg",
                "-y",
                "-ss", str(start),
                "-i", str(source_file),
                "-t", str(data.duration),
                "-map", "0:v:0",
                "-map", "0:a?",
                "-c:v", "libx264",
                "-preset", "veryfast",
                "-crf", "23",
                "-c:a", "aac",
                "-b:a", "128k",
                "-movflags", "+faststart",
                str(output_file),
            ]

            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=600,
            )

            if result.returncode != 0 or not output_file.exists():
                raise RuntimeError(
                    f"Could not create clip {index}: "
                    f"{result.stderr[-1200:]}"
                )

            clips.append({
                "name": f"Short {index}",
                "duration": data.duration,
                "download_url": f"/downloads/{filename}",
            })

        return {
            "message": "Shorts created successfully.",
            "clips": clips,
        }

    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=str(exc)[:1500],
        )

    finally:
        shutil.rmtree(job_dir, ignore_errors=True)
        
