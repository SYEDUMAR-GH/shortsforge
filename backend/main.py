
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from yt_dlp import YoutubeDL
import os

app = FastAPI(title="ShortsForge API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

class ClipRequest(BaseModel):
    url: str
    count: int = 5
    duration: int = 30

@app.get("/")
def home():
    return {"status": "ShortsForge API is running"}

@app.post("/clip")
def create_clips(data: ClipRequest):
    return {
        "message": "Backend connected. Clip processing will be added next.",
        "url": data.url,
        "count": data.count,
        "duration": data.duration
    }
  
