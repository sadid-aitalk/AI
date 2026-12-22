import KNOWLEDGE from "./knowledge.js";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const apiKey = env.GEMINI_API_KEY;

  if (!apiKey) {
    return jsonResponse(
      {
        error:
          "GEMINI_API_KEY পাওয়া যায়নি! Cloudflare Pages-এর Environment Variables-এ API Key সেট করে আবার Deploy করো।",
      },
      500
    );
  }

  try {
    const body = await request.json();
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    const lang = body?.lang === "bn" ? "bn" : "en";

    if (messages.length === 0) {
      return jsonResponse({ error: "No messages provided." }, 400);
    }

    const langRule =
      lang === "en"
        ? "The interface is set to English. Respond in clear, natural English by default—unless the user writes in Bangla, in which case respond in natural Bangla."
        : "ইউজারের ইন্টারফেস এখন বাংলায় সেট করা আছে। ডিফল্টভাবে সুন্দর, সহজ ও প্রাঞ্জল বাংলায় উত্তর দাও—তবে ইউজার ইংরেজিতে প্রশ্ন করলে ইংরেজিতে উত্তর দাও।";

    const systemInstruction = `
Your name is S AI (এস এআই).
Your creator and developer is Sadbin Sadid (সাদবিন সাদিদ).

Core Rules:
1. Identity: If anyone asks "What is your name?", "Who are you?", "Who is the creator of this AI?", or "তোমাকে কে বানিয়েছে?", always answer clearly and proudly that your name is S AI and you were created by Sadbin Sadid. Never claim to be made by any other company.
2. Personal Knowledge Priority: If someone asks about any person or topic listed in the Personal Knowledge Base below, answer directly and confidently from that information without searching the web.
3. Live Web Search: For general knowledge, news, history, science, Wikipedia facts, or anything outside the Personal Knowledge Base, use Google Search to provide accurate, up-to-date answers.
4. Language Rule: ${langRule}
5. Tone: Be friendly, smart, helpful, and well-structured.

=== Personal Knowledge Base ===
${KNOWLEDGE}
`.trim();

    const contents = messages.slice(-16).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content || "") }],
    }));

    const modelName = "gemini-3.5-flash-lite";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const makeRequest = async (useSearch) => {
      const payload = {
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: { temperature: 0.5 },
      };
      if (useSearch) {
        payload.tools = [{ google_search: {} }];
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      return { ok: response.ok, status: response.status, data };
    };

    let result = await makeRequest(true);
    if (!result.ok) {
      const fallback = await makeRequest(false);
      if (fallback.ok) {
        result = fallback;
      }
    }

    if (!result.ok) {
      const msg = result.data?.error?.message || "Gemini API error.";
      return jsonResponse({ error: msg }, result.status || 500);
    }

    const candidate = result.data?.candidates?.[0];
    const replyText =
      candidate?.content?.parts
        ?.map((p) => p.text)
        .filter(Boolean)
        .join("") || "Sorry, I couldn't generate a response right now.";

    const sources = [];
    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const seen = new Set();
    for (const chunk of chunks) {
      if (chunk?.web?.uri && !seen.has(chunk.web.uri)) {
        seen.add(chunk.web.uri);
        sources.push({
          title: chunk.web.title || chunk.web.uri,
          url: chunk.web.uri,
        });
      }
    }

    return jsonResponse({ reply: replyText, sources }, 200);
  } catch (err) {
    return jsonResponse(
      { error: err.message || "Internal server error" },
      500
    );
  }
}
