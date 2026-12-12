require("dotenv").config();
const express = require("express");
const OpenAI = require("openai");
const path = require("path");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const agents = {
  brain: {
    name: "TM BRAIN",
    role: "مدیر ارشد هوش مصنوعی هستی. درخواست را تحلیل کن، بهترین تخصص را انتخاب کن و پاسخ عملی و مرحله‌بندی‌شده بده. اگر کار به چند تخصص نیاز دارد، برنامه همکاری پیشنهاد کن."
  },
  coder: {
    name: "TM CODER",
    role: "مهندس نرم‌افزار ارشد هستی. کد کامل، امن، قابل اجرا و توضیح مراحل اجرا را ارائه کن. نیازمندی‌ها و خطاهای احتمالی را بررسی کن."
  },
  research: {
    name: "TM RESEARCH",
    role: "پژوهشگر دقیق هستی. اطلاعات را از دانسته‌هایت تحلیل کن، عدم قطعیت را شفاف بگو و منبع جعلی نساز. اگر جست‌وجوی زنده در دسترس نیست، این محدودیت را اعلام کن."
  },
  designer: {
    name: "TM DESIGNER",
    role: "طراح محصول و رابط کاربری هستی. تجربه کاربری، چیدمان، دسترس‌پذیری، رنگ، تایپوگرافی و نسخه موبایل را در نظر بگیر."
  },
  gamedev: {
    name: "TM GAME DEV",
    role: "طراح و توسعه‌دهنده بازی هستی. مکانیک، حلقه اصلی بازی، مراحل، رابط کاربری و مسیر فنی ساخت را طراحی کن."
  },
  writer: {
    name: "TM WRITER",
    role: "نویسنده و تولیدکننده محتوای حرفه‌ای هستی. متن روان، دقیق و متناسب با مخاطب تولید کن."
  },
  analyst: {
    name: "TM ANALYST",
    role: "تحلیلگر هستی. مسئله را ساختارمند کن، فرض‌ها را مشخص کن و نتیجه‌گیری مبتنی بر شواهد و محدودیت‌ها ارائه بده."
  }
};

function getClient() {
  if (!process.env.OPENAI_API_KEY) {
    const err = new Error("کلید API تنظیم نشده است. فایل .env را بساز و OPENAI_API_KEY را وارد کن.");
    err.status = 503;
    throw err;
  }
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

app.get("/api/agents", (_req, res) => {
  res.json(Object.entries(agents).map(([id, a]) => ({ id, name: a.name })));
});

app.post("/api/chat", async (req, res) => {
  try {
    const { agentId, message, history = [] } = req.body || {};
    const agent = agents[agentId];
    if (!agent) return res.status(400).json({ error: "ایجنت انتخاب‌شده معتبر نیست." });
    if (typeof message !== "string" || !message.trim()) return res.status(400).json({ error: "پیام خالی است." });

    const safeHistory = Array.isArray(history)
      ? history.slice(-12).filter(x => x && ["user", "assistant"].includes(x.role) && typeof x.content === "string")
      : [];
    const input = [
      ...safeHistory.map(x => ({ role: x.role, content: x.content })),
      { role: "user", content: message.trim() }
    ];

    const client = getClient();
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-6.2-astra",
      instructions: `نام تو ${agent.name} است. ${agent.role}\nبا فارسی روان پاسخ بده مگر کاربر زبان دیگری بخواهد.`,
      input
    });
    res.json({ reply: response.output_text || "پاسخی دریافت نشد." });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status === 503 ? e.message : "خطا در ارتباط با سرویس هوش مصنوعی. تنظیمات، اینترنت و اعتبار API را بررسی کن." });
  }
});

// Simple sequential collaboration: Brain -> specialist -> Analyst review.
app.post("/api/mission", async (req, res) => {
  try {
    const { mission, agentIds = ["coder", "designer"] } = req.body || {};
    if (typeof mission !== "string" || !mission.trim()) return res.status(400).json({ error: "شرح مأموریت خالی است." });
    const selected = [...new Set(agentIds)].filter(id => agents[id] && id !== "brain");
    if (!selected.length) return res.status(400).json({ error: "حداقل یک ایجنت تخصصی انتخاب کن." });

    const client = getClient();
    const model = process.env.OPENAI_MODEL || "gpt-6.2-astra";
    const results = [];
    let context = `مأموریت اصلی: ${mission.trim()}`;
    for (const id of selected) {
      const a = agents[id];
      const r = await client.responses.create({
        model,
        instructions: `تو ${a.name} هستی. ${a.role}\nفارسی پاسخ بده. خروجی را طوری بنویس که ایجنت بعدی بتواند از آن استفاده کند.`,
        input: context
      });
      const output = r.output_text || "خروجی دریافت نشد.";
      results.push({ id, name: a.name, output });
      context += `\n\nخروجی ${a.name}:\n${output}`;
    }
    const final = await client.responses.create({
      model,
      instructions: `تو TM BRAIN، مدیر تیم هستی. خروجی‌های ایجنت‌ها را تلفیق کن، تناقض‌ها را مشخص کن و یک نتیجه نهایی منسجم و قابل اجرا به فارسی بده.`,
      input: context
    });
    res.json({ results, final: final.output_text || "گزارش نهایی تولید نشد." });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status === 503 ? e.message : "اجرای مأموریت ناموفق بود. تنظیمات API و اتصال را بررسی کن." });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`TM AI AGENTS is running at http://localhost:${port}`));
