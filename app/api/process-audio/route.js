import { NextResponse } from "next/server";

export async function POST(req) {
  try {
    const formData = await req.formData();
    const audioFile = formData.get("file");

    // 1. Transcribe with Groq Whisper
    const transcribeForm = new FormData();
    transcribeForm.append("file", audioFile, "audio.webm");
    transcribeForm.append("model", "whisper-large-v3-turbo");

    const transcribeRes = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: transcribeForm,
      },
    );

    if (!transcribeRes.ok) {
      throw new Error(`Transcription failed: ${transcribeRes.status}`);
    }

    const { text } = await transcribeRes.json();

    if (!text || !text.trim()) {
      return NextResponse.json({ text: "", keywords: [] });
    }

    // 2. Extract keywords via LLM (better than regex stopword filtering)
    const keywordRes = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          messages: [
            {
              role: "system",
              content:
                "Extract up to 8 keywords that are exact words or short phrases taken verbatim from the user's text. Do not add related concepts or synonyms. Respond ONLY with a JSON array of strings.",
            },
            { role: "user", content: text },
          ],
          temperature: 0,
        }),
      },
    );

    const keywordData = await keywordRes.json();
    let keywords = [];
    try {
      keywords = JSON.parse(keywordData.choices[0].message.content);
    } catch {
      keywords = [];
    }

    return NextResponse.json({ text, keywords });
  } catch (err) {
    console.error("process-audio error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
