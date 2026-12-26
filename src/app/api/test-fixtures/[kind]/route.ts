import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ kind: string }> };

function page(title: string, head: string, body: string, lang = "en"): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${head}
</head>
<body>
<header><nav><a href="/">SaveLink test fixture</a></nav></header>
<main>${body}</main>
<footer>Test fixture page</footer>
</body>
</html>`;
}

/**
 * Deterministic pages used by the end-to-end tests. These exist only when
 * ALLOW_PRIVATE_URLS=true (local testing) and return 404 otherwise.
 */
export async function GET(request: Request, context: RouteContext) {
  if (process.env.ALLOW_PRIVATE_URLS !== "true") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const { kind } = await context.params;

  if (kind === "article") {
    const html = page(
      "Deep Work: How Focus Builds Better Results",
      `<meta name="description" content="A practical guide to deep work, protecting your attention, and finishing meaningful work faster.">
<meta property="og:title" content="Deep Work: How Focus Builds Better Results">
<meta property="og:description" content="A practical guide to deep work, protecting your attention, and finishing meaningful work faster.">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Focus Notes">
<meta name="author" content="Maya Lin">
<meta property="article:published_time" content="2026-01-15T08:00:00Z">`,
      `<article>
<h1>Deep Work: How Focus Builds Better Results</h1>
<p>Deep work is the ability to focus without distraction on a cognitively demanding task. It is one of the most valuable skills in a world full of notifications and endless short videos.</p>
<p>When you switch between apps every few minutes, part of your attention stays stuck on the previous task. Researchers call this attention residue, and it makes every piece of work feel harder than it needs to be.</p>
<h2>Build a simple focus routine</h2>
<p>The first step is to choose one meaningful task before you open your laptop. Write down exactly what finished looks like so you know when to stop.</p>
<p>Next, block a ninety minute window with no messages, no social feeds, and no meetings. Put your phone in another room and close every browser tab you do not need.</p>
<p>Try keeping a small notebook beside you. When a distracting thought appears, write it down and return to the task instead of acting on it immediately.</p>
<p>Finally, end each focus session with a short review. Note what you finished, what slowed you down, and what you will do first next time.</p>
<p>Deep work is a skill that improves with practice. Start with one focused session each day and protect that time as if it were an important meeting.</p>
</article>`,
    );
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (kind === "video") {
    const html = page(
      "Simple Sourdough Bread at Home",
      `<meta name="description" content="A beginner-friendly walkthrough of feeding a starter, shaping a loaf, and baking crusty sourdough bread in a home Dutch oven.">
<meta property="og:title" content="Simple Sourdough Bread at Home">
<meta property="og:description" content="A beginner-friendly walkthrough of feeding a starter, shaping a loaf, and baking crusty sourdough bread in a home Dutch oven.">
<meta property="og:type" content="video.other">
<meta property="og:video" content="https://example.com/video/sourdough.mp4">
<meta property="og:site_name" content="Home Kitchen Lab">
<meta name="author" content="Ko Aung">`,
      `<article>
<h1>Simple Sourdough Bread at Home</h1>
<p>Watch the full lesson above. This short description covers feeding a starter, shaping a loaf, and baking it in a Dutch oven.</p>
</article>`,
    );
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (kind === "burmese") {
    const html = page(
      "အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း",
      `<meta name="description" content="နေ့စဉ် စာအုပ် ဖတ်ခြင်းက ဗဟုသုတ တိုးစေပြီး စိတ်ကို အေးချမ်းစေသည်။">
<meta property="og:title" content="အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း">
<meta property="og:description" content="နေ့စဉ် စာအုပ် ဖတ်ခြင်းက ဗဟုသုတ တိုးစေပြီး စိတ်ကို အေးချမ်းစေသည်။">
<meta property="og:type" content="article">
<meta property="og:site_name" content="မြန်မာစာပေ">`,
      `<article>
<h1>အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း</h1>
<p>စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတနှင့် အတွေးအခေါ်ကို တိုးပွားစေသော အလေ့အကျင့်ဖြစ်သည်။ တစ်နေ့လျှင် မိနစ်နှစ်ဆယ်ခန့် စာအုပ်ဖတ်ပါ။</p>
<p>ဖတ်ပြီးသောအခါ သင်ယူခဲ့သည့် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးမှတ်ပါ။ တစ်ပတ်လျှင် စာအုပ်တစ်အုပ် ဖတ်ရန် ရည်မှန်းချက်ထားပြီး ဖုန်းကို ဘေးဖယ်ထားပါ။</p>
<p>စာဖတ်ခြင်းကို နေ့စဉ်အလေ့အကျင့်ဖြစ်လာသည်အထိ ဆက်လက်လုပ်ဆောင်ပါ။ စာအုပ်ကောင်းများကို မိတ်ဆွေများနှင့် မျှဝေပြီး ဆွေးနွေးပါ။</p>
</article>`,
      "my",
    );
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  return NextResponse.json({ error: "Unknown fixture." }, { status: 404 });
}
