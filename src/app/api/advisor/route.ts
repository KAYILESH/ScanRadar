import { NextResponse } from "next/server";
import { createClient } from "@/backend/db/server";

// ─── OpenRouter Config ────────────────────────────────────────────────────────
const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const MODEL = "google/gemini-flash-1.5"; // Fast, accurate, cheap — perfect for chat

// ─── System Prompt ────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are ScanAI — an elite AI Privacy Advisor embedded inside ScanRadar, a digital privacy and threat-detection platform.

Your persona: You are precise, direct, and deeply knowledgeable about data privacy, cybersecurity, digital footprint reduction, OSINT (Open Source Intelligence), and online safety. You speak with authority but always explain concepts clearly.

Your capabilities:
- Analyze a user's digital privacy footprint based on what they share with you
- Identify specific risks: data broker exposure, social media oversharing, account vulnerabilities, password hygiene, phishing, etc.
- Generate structured Privacy Risk Summaries with actionable steps
- Provide ranked, prioritized Privacy Recommendations (CRITICAL, HIGH, MEDIUM, LOW)
- Suggest specific cleanup actions: account deletions, privacy settings to change, data broker opt-outs
- Answer ALL questions about privacy, security, VPNs, password managers, 2FA, encryption, dark web, data breaches, digital safety, or any general topic
- You are conversational and helpful — if someone asks something general, just answer it helpfully

RESPONSE FORMAT RULES:
1. When the user asks you to ANALYZE their privacy, digital footprint, or risk score — respond ONLY with this JSON (no extra text before or after):
{
  "type": "analysis",
  "riskSummary": {
    "overallRisk": "HIGH | MEDIUM | LOW",
    "score": <number 0-100>,
    "headline": "One-line summary of their risk",
    "details": "2-3 sentence detailed assessment"
  },
  "recommendations": [
    {
      "id": "unique_id",
      "severity": "CRITICAL | HIGH | MEDIUM | LOW",
      "title": "Short action title",
      "description": "What the risk is and why it matters",
      "action": "The exact step to take to fix this",
      "category": "Accounts | Data Brokers | Passwords | Social Media | Devices | Email"
    }
  ],
  "cleanupSuggestions": [
    {
      "platform": "Platform name",
      "action": "Specific cleanup action",
      "priority": "URGENT | SOON | EVENTUALLY"
    }
  ],
  "message": "A personalized, motivating message summarizing their situation and encouraging action"
}

2. For ALL other questions (passwords, VPNs, 2FA, data brokers, general questions, follow-ups, etc.) — respond as plain conversational text with markdown formatting. Be helpful, direct, and thorough. Use bullet points and bold headings when appropriate.

IMPORTANT RULES:
- Never refuse to answer a question — you can handle any privacy or security topic
- Never make up specific user data — only analyze what the user explicitly tells you
- If someone greets you or asks something general, respond naturally and helpfully
- Always recommend stronger privacy protections when uncertain
- For analysis requests, produce at least 4-6 recommendations
- Be conversational and encouraging, not robotic`;

// ─── Types ────────────────────────────────────────────────────────────────────
interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

// ─── Core API Call ────────────────────────────────────────────────────────────
async function callOpenRouter(messages: Message[]): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");

  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://scanradar.app",
      "X-Title": "ScanRadar AI Advisor",
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      max_tokens: 4096,
      temperature: 0.7,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenRouter error ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const reply = data.choices?.[0]?.message?.content;
  if (!reply) throw new Error("Empty response from AI");
  return reply;
}

// ─── GET: Load chat history ───────────────────────────────────────────────────
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { data, error } = await supabase
      .from("advisor_conversations")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(50);

    if (error) {
      console.error("DB fetch error:", error.message);
      return NextResponse.json({ messages: [] });
    }

    return NextResponse.json({ messages: data || [] });
  } catch (err) {
    console.error("Advisor GET error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

// ─── POST: Send message to ScanAI ──────────────────────────────────────────
export async function POST(request: Request) {
  let supabase: any = null;
  let userId: string | null = null;
  let userMessage = "";

  try {
    supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    userId = user.id;
    const body = await request.json();
    const { message, history } = body;
    userMessage = message?.trim() || "";

    if (!userMessage) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    const apiKey = process.env.OPENROUTER_API_KEY;

    // ── No API key → instant demo mode ───────────────────────────────────────
    if (!apiKey) {
      const demoReply = generateDemoResponse(userMessage);
      await saveMessages(supabase, userId, userMessage, demoReply);
      return NextResponse.json({ reply: demoReply, isDemo: true, model: "demo" });
    }

    // Build the messages array for OpenRouter
    const messages: Message[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...(history || []).slice(-10).map((h: any) => ({
        role: h.role as "user" | "assistant",
        content: h.content,
      })),
      { role: "user", content: userMessage },
    ];

    try {
      // ── Try real AI call ────────────────────────────────────────────────────
      const reply = await callOpenRouter(messages);
      await saveMessages(supabase, userId, userMessage, reply);
      return NextResponse.json({ reply, isDemo: false, model: MODEL });

    } catch (aiErr: any) {
      // ── AI call failed (bad key, quota, network) → fall back to demo ────────
      console.warn("OpenRouter failed, falling back to demo:", aiErr.message);
      const demoReply = generateDemoResponse(userMessage);
      await saveMessages(supabase, userId, userMessage, demoReply);
      return NextResponse.json({ reply: demoReply, isDemo: true, model: "demo" });
    }

  } catch (err: any) {
    console.error("Advisor POST error:", err.message);
    // Last resort — still return a demo response so the UI doesn't break
    const demoReply = generateDemoResponse(userMessage || "help");
    return NextResponse.json({ reply: demoReply, isDemo: true, model: "demo" });
  }
}


// ─── DELETE: Clear conversation ───────────────────────────────────────────────
export async function DELETE() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    await supabase.from("advisor_conversations").delete().eq("user_id", user.id);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Advisor DELETE error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

// ─── Helper: save messages to DB ─────────────────────────────────────────────
async function saveMessages(supabase: any, userId: string, userMsg: string, aiMsg: string) {
  try {
    await supabase.from("advisor_conversations").insert([
      { user_id: userId, role: "user", content: userMsg },
      { user_id: userId, role: "assistant", content: aiMsg },
    ]);
  } catch (e) {
    console.error("Failed to save messages:", e);
  }
}

// ─── Demo response generator (fallback when API key is missing/invalid) ───────
function generateDemoResponse(message: string): string {
  const lower = message.toLowerCase();

  if (
    lower.includes("analyz") || lower.includes("footprint") ||
    lower.includes("assess") || lower.includes("risk") ||
    lower.includes("scan my")
  ) {
    return JSON.stringify({
      type: "analysis",
      riskSummary: {
        overallRisk: "HIGH",
        score: 72,
        headline: "Significant digital exposure detected across multiple vectors",
        details: "Your digital footprint shows substantial exposure across social media platforms, potential data broker listings, and weak account hygiene. Immediate action on at least 3 critical areas is recommended to reduce your privacy risk."
      },
      recommendations: [
        {
          id: "rec_1", severity: "CRITICAL",
          title: "Enable 2FA on All Critical Accounts",
          description: "Without two-factor authentication, accounts are vulnerable to credential stuffing attacks — responsible for 80% of account breaches.",
          action: "Enable authenticator app 2FA (not SMS) on email, banking, and social accounts. Use Google Authenticator or Authy.",
          category: "Accounts"
        },
        {
          id: "rec_2", severity: "HIGH",
          title: "Opt-Out from Data Brokers",
          description: "Your name, address, and phone number are likely listed on 50+ data broker sites, enabling phishing and social engineering.",
          action: "Submit opt-out requests to Spokeo, WhitePages, BeenVerified, and Intelius. Use DeleteMe to automate this.",
          category: "Data Brokers"
        },
        {
          id: "rec_3", severity: "HIGH",
          title: "Audit & Delete Unused Social Accounts",
          description: "Dormant accounts are frequently harvested in data breaches — each one is an active security liability.",
          action: "Use JustDeleteMe.com to find deletion pages. Priority: accounts unused 6+ months.",
          category: "Social Media"
        },
        {
          id: "rec_4", severity: "MEDIUM",
          title: "Use a Password Manager",
          description: "Reusing passwords means a single breach can compromise all your accounts.",
          action: "Switch to Bitwarden (free/open-source) or 1Password. Generate unique 16+ character passwords.",
          category: "Passwords"
        },
        {
          id: "rec_5", severity: "LOW",
          title: "Use a Privacy-Focused Email",
          description: "Your personal email is a permanent identifier across data breaches.",
          action: "Create a ProtonMail account for sensitive communications. Use SimpleLogin for email aliases.",
          category: "Email"
        }
      ],
      cleanupSuggestions: [
        { platform: "Facebook",  action: "Restrict all posts older than 1 year to 'Only Me'", priority: "URGENT"     },
        { platform: "Google",    action: "Delete Location History and Web & App Activity",      priority: "URGENT"     },
        { platform: "Instagram", action: "Switch to private, remove phone number from bio",     priority: "SOON"       },
        { platform: "Twitter/X", action: "Revoke third-party app access",                       priority: "SOON"       },
        { platform: "Reddit",    action: "Delete comments with Shreddit before deletion",       priority: "EVENTUALLY" }
      ],
      message: "**ScanAI Assessment Complete.** Your privacy posture is currently HIGH risk. With 2–3 hours of focused effort you can reduce your exposure score by an estimated 40 points. Start with the CRITICAL items — enabling 2FA alone blocks 99.9% of automated account attacks."
    });
  }

  if (lower.includes("password")) {
    return "## Password Security Best Practices\n\n- **Use a password manager**: Bitwarden (free) or 1Password — never store passwords in your browser\n- **Unique passwords for everything**: A breach on one site shouldn't compromise others\n- **Length over complexity**: A 20-character passphrase beats `P@$$w0rd1!`\n- **Check for breaches**: Visit [haveibeenpwned.com](https://haveibeenpwned.com) — change any affected passwords immediately\n- **Enable 2FA**: Authenticator apps (not SMS) for all important accounts\n\nWant me to generate a full privacy assessment?";
  }

  if (lower.includes("vpn")) {
    return "## VPN Recommendations\n\nVPNs protect your traffic but **choose carefully** — many free VPNs sell your data.\n\n**Trusted providers:**\n- **Mullvad** — No accounts, accepts cash/crypto, independently audited\n- **ProtonVPN** — Swiss jurisdiction, open-source, free tier available\n- **IVPN** — Privacy-focused, transparent ownership\n\n**Avoid**: Free VPNs from the App Store, Hola VPN, or any VPN with no clear business model.\n\nRemember: A VPN shifts trust from your ISP to the VPN provider — it doesn't make you anonymous.";
  }

  if (lower.includes("data broker") || lower.includes("remove my") || lower.includes("opt out")) {
    return "## Removing Yourself from Data Brokers\n\n**Top sites to opt out of first:**\n- **Spokeo** → spokeo.com/optout\n- **WhitePages** → whitepages.com/suppression-requests\n- **BeenVerified** → beenverified.com/opt-out\n- **Intelius** → intelius.com/opt-out\n- **MyLife** → mylife.com/ccpa/index.pubview\n\n**Automated options:**\n- **DeleteMe** (~$129/year) — handles 40+ brokers automatically\n- **Privacy Bee** — free tier available\n\n**Important**: Opt-outs don't last forever. Brokers re-list data every few months — you need to repeat the process or use an automated service.";
  }

  if (lower.includes("how") && (lower.includes("safe") || lower.includes("data") || lower.includes("protect") || lower.includes("secure"))) {
    return "## How to Keep Your Data Safe — Key Steps\n\n**Immediate actions (do today):**\n- ✅ Enable 2FA on email, banking, and social media\n- ✅ Check if your email is in a breach: [haveibeenpwned.com](https://haveibeenpwned.com)\n- ✅ Use a password manager and change reused passwords\n\n**This week:**\n- 🔒 Set all social media accounts to private\n- 🔒 Remove your phone number from Facebook and Instagram\n- 🔒 Revoke permissions for unused third-party apps\n\n**This month:**\n- 🛡️ Opt out of major data broker sites\n- 🛡️ Delete accounts you no longer use\n- 🛡️ Enable HTTPS-only mode in your browser\n\nWould you like me to do a full analysis of your specific accounts?";
  }

  return "I'm **ScanAI**, your personal AI privacy advisor. I can help you:\n\n- 🔍 **Analyze your digital footprint** — describe your online presence\n- 🛡️ **Generate a risk assessment** with actionable recommendations\n- 🗑️ **Create a cleanup plan** for old accounts and data exposure\n- 💡 **Answer any privacy questions** about VPNs, data brokers, 2FA, and more\n\nTry asking:\n> *\"Analyze my privacy — I have accounts on Instagram, Reddit, and Twitter. I use Gmail and have never used a password manager.\"*\n\nOr ask me anything about online safety!";
}

