import json
import os
import re
from typing import List, Optional

import edge_tts
import fitz  # PyMuPDF
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
import openai

app = FastAPI(title="Students Weapon API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = os.environ.get("UPLOAD_DIR", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
MODEL_NAME = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")

VOICE_MAP = {
    "English": "en-IN-NeerjaNeural",
    "Hindi": "hi-IN-SwaraNeural",
    "Kannada": "kn-IN-SapnaNeural",
    "Tamil": "ta-IN-PallaviNeural",
    "Telugu": "te-IN-ShrutiNeural",
    "Malayalam": "ml-IN-SobhanaNeural",
    "Marathi": "mr-IN-AarohiNeural",
    "Bengali": "bn-IN-TanishaaNeural",
    "Spanish": "es-ES-ElviraNeural",
}


def get_client() -> openai.OpenAI:
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="Set GEMINI_API_KEY or OPENAI_API_KEY before starting the server.",
        )
    return openai.OpenAI(
        api_key=api_key,
        base_url=GEMINI_BASE_URL,
        timeout=60.0,
    )


def read_pdf_text(file_path: str, max_chars: int = 12000) -> str:
    try:
        doc = fitz.open(file_path)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not open PDF: {exc}") from exc
    text = "".join(page.get_text() for page in doc)
    doc.close()
    return text[:max_chars]


def parse_json_response(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Model returned invalid JSON: {exc}",
        ) from exc


def run_chat(prompt: str) -> str:
    client = get_client()
    try:
        response = client.chat.completions.create(
            model=MODEL_NAME,
            messages=[{"role": "user", "content": prompt}],
        )
        return response.choices[0].message.content or ""
    except openai.APIStatusError as exc:
        raise HTTPException(
            status_code=exc.status_code or 502,
            detail=f"Model API error: {exc.message}",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Request failed: {exc}",
        ) from exc


@app.get("/health")
async def health_check():
    has_key = bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("OPENAI_API_KEY"))
    return {"status": "ok", "model": MODEL_NAME, "api_key_configured": has_key}


@app.post("/api/process-pdf")
async def process_pdf(file: UploadFile = File(...)):
    safe_name = os.path.basename(file.filename or "uploaded.pdf")
    file_path = os.path.join(UPLOAD_DIR, safe_name)
    with open(file_path, "wb") as buffer:
        buffer.write(await file.read())

    text = read_pdf_text(file_path, max_chars=12000)
    if not text.strip():
        raise HTTPException(status_code=400, detail="No extractable text found in PDF.")

    prompt = f"""
    Analyze the following PDF text and return ONLY valid JSON (no markdown fences, no extra text) with keys:
- "summary": concise overview of the document
- "key_features": list of key points/takeaways (strings)
- "topics": list of important topics/themes (short strings)

    Text:
    {text}
    """

    raw_content = run_chat(prompt)
    insights = parse_json_response(raw_content)
    return {"filename": safe_name, "insights": insights}


@app.post("/api/explain-topic")
async def explain_topic(
    filename: str = Form(...),
    topic: str = Form(...),
    language: str = Form("English"),
):
    safe_name = os.path.basename(filename)
    file_path = os.path.join(UPLOAD_DIR, safe_name)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Uploaded PDF not found on server.")

    context = read_pdf_text(file_path, max_chars=15000)
    prompt = f"""
    You are a friendly study tutor.
    Explain the topic "{topic}" from the document below in a VERY EASY, beginner-friendly way.
    Rules:
- Write the entire explanation in {language}.
- Avoid heavy jargon; if a technical term is needed, explain it simply right away.
- Use a relatable real-life analogy and short, clear sentences suitable for listening out loud.
- Do not use markdown symbols like **, ##, or bullet asterisks that sound awkward when read aloud by text-to-speech.

    Document Content:
    {context}
    """

    explanation = run_chat(prompt)
    return {"topic": topic, "language": language, "explanation": explanation}


@app.post("/api/tts")
async def text_to_speech(
    text: str = Form(...),
    language: str = Form("English"),
):
    cleaned = text.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="No text provided for voice.")

    voice = VOICE_MAP.get(language, "en-IN-NeerjaNeural")
    audio_chunks = bytearray()

    try:
        communicate = edge_tts.Communicate(text=cleaned[:4000], voice=voice, rate="+0%")
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.extend(chunk["data"])
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Voice generation failed: {exc}") from exc

    if not audio_chunks:
        raise HTTPException(status_code=502, detail="No audio generated.")

    return Response(content=bytes(audio_chunks), media_type="audio/mpeg")


@app.post("/api/ask-question")
async def ask_question(
    filename: str = Form(...),
    question: str = Form(...),
    simple_mode: bool = Form(False),
):
    safe_name = os.path.basename(filename)
    file_path = os.path.join(UPLOAD_DIR, safe_name)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Uploaded PDF not found on server.")

    context = read_pdf_text(file_path, max_chars=15000)
    style = (
        "Explain in a very easy, simple way like teaching a beginner, using plain words and short examples."
        if simple_mode
        else "Answer clearly and accurately using the provided document context."
    )

    prompt = f"""
    {style}

    Document Content:
    {context}

    Question: {question}
    """

    answer = run_chat(prompt)
    return {"answer": answer}


@app.post("/api/compress-pdf")
async def compress_pdf(request: Request, file: UploadFile = File(...)):
    safe_name = os.path.basename(file.filename or "uploaded.pdf")
    input_path = os.path.join(UPLOAD_DIR, safe_name)
    output_name = f"compressed_{safe_name}"
    output_path = os.path.join(UPLOAD_DIR, output_name)

    with open(input_path, "wb") as buffer:
        buffer.write(await file.read())

    try:
        doc = fitz.open(input_path)
        doc.save(output_path, deflate=True, garbage=4)
        doc.close()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not compress PDF: {exc}") from exc

    original_mb = round(os.path.getsize(input_path) / (1024 * 1024), 2)
    compressed_mb = round(os.path.getsize(output_path) / (1024 * 1024), 2)

    base_url = os.environ.get("PUBLIC_API_URL") or str(request.base_url).rstrip("/")
    return {
        "original_size_mb": original_mb,
        "compressed_size_mb": compressed_mb,
        "download_url": f"{base_url}/api/download/{output_name}",
    }


@app.get("/api/download/{filename}")
async def download_file(filename: str):
    safe_name = os.path.basename(filename)
    file_path = os.path.join(UPLOAD_DIR, safe_name)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=file_path, filename=safe_name, media_type="application/pdf")


@app.post("/api/predict-exam")
async def predict_exam(
    notes_file: Optional[UploadFile] = File(None),
    papers: List[UploadFile] = File(...),
):
    notes_text = "No notes uploaded."
    if notes_file:
        safe_notes = os.path.basename(notes_file.filename or "notes.pdf")
        notes_path = os.path.join(UPLOAD_DIR, f"notes_{safe_notes}")
        with open(notes_path, "wb") as buffer:
            buffer.write(await notes_file.read())
        notes_text = read_pdf_text(notes_path, max_chars=10000)

    papers_text = ""
    for idx, paper in enumerate(papers):
        safe_paper = os.path.basename(paper.filename or f"paper_{idx}.pdf")
        paper_path = os.path.join(UPLOAD_DIR, f"paper_{idx}_{safe_paper}")
        with open(paper_path, "wb") as buffer:
            buffer.write(await paper.read())
        extracted = read_pdf_text(paper_path, max_chars=6000)
        papers_text += f"\n--- QUESTION PAPER {idx + 1}: {safe_paper} ---\n{extracted}\n"

    prompt = f"""
    You are an exam preparation assistant for a college student with multiple Continuous Assessment (CA) exams (such as CA 1, CA 2, CA 3) taught by the same faculty member.
    The uploaded question paper(s) represent earlier exam(s) set by this faculty (such as CA 1 or a prior test), and the notes represent the upcoming exam's syllabus/notes (such as CA 2).

    Analyze how this faculty frames questions, their difficulty/marks style, recurring question patterns, and the upcoming notes, and return ONLY valid JSON (no markdown fences, no extra text) with keys:
- "high_probability_topics": list of strings
- "predicted_questions": list of objects with "question", "likely_marks_or_type", and "why_predicted"
- "faculty_pattern_notes": string explaining how this faculty frames questions and how their earlier CA style carries into the next CA
- "tonight_revision_checklist": list of strings

    UPCOMING EXAM NOTES / SYLLABUS:
    {notes_text}

    EARLIER FACULTY QUESTION PAPER(S):
    {papers_text}
    """

    raw_content = run_chat(prompt)
    prediction = parse_json_response(raw_content)
    return {"prediction": prediction}