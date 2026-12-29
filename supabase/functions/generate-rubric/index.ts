// 답안지 원문과 지금 채점 기준을 비교해 「바뀐 항목만」 돌려준다. (admin.html 정답 자료 관리에서 호출)
// 시크릿: ANTHROPIC_API_KEY. SUPABASE_URL / SUPABASE_ANON_KEY 는 Supabase 가 자동으로 넣어 준다.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const TIME_LIMIT_MS = 140_000; // Supabase 무료 요금제 함수 제한 150초

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const itemFields = {
  section: { type: "string" },
  label: { type: "string" },
  weight: { type: "integer" },
  patterns: { type: "array", items: { type: "array", items: { type: "string" } } },
};
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "remove", "update", "add"],
  properties: {
    summary: { type: "string" },
    remove: { type: "array", items: { type: "integer" } },
    update: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "weight", "patterns"],
        properties: { id: { type: "integer" }, label: itemFields.label, weight: itemFields.weight, patterns: itemFields.patterns },
      },
    },
    add: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["section", "label", "weight", "patterns"], properties: itemFields },
    },
  },
};

const SYSTEM = `당신은 화장품 마케팅 플랫폼 「글로브」 매니저 시험의 채점 기준을 관리합니다. 응시자는 스크립트를 외워 백지에 쓰고, 프로그램이 채점 항목마다 인정 단어가 답안에 있는지로 채점합니다. 새 답안지 원문에 맞게 지금 채점 기준에서 바꿀 부분만 답하세요.

채점 방식
- patterns 는 [[단어, 단어], [단어]] 형태입니다. 안쪽 묶음은 단어가 모두 있어야 하고, 묶음 중 하나만 맞으면 그 항목을 인정합니다.
- 답안 전체에서 공백과 문장부호를 지우고 부분 문자열로 찾습니다. 두 단어가 붙어 나와야 할 때만 "컷 순서"처럼 한 단어로 적으세요.

바꾸는 기준
- 원문에 그대로 있는 내용의 항목은 건드리지 마세요. 어떤 목록에도 넣지 않으면 유지됩니다.
- remove: 새 원문에서 그 내용이 사라진 항목의 번호. 단어가 우연히 다른 곳에 있어도 내용이 없으면 지웁니다.
- update: 내용은 남아 있지만 숫자, 이름, 표현이 바뀐 항목. 라벨도 새 원문에 맞춥니다.
- add: 새 원문에 있는데 지금 기준에 없는 내용. 원문을 처음부터 끝까지 훑어 응시자가 외워야 할 핵심 내용을 빠짐없이 넣되, 이미 있는 항목과 겹치지 않게 하세요. section 은 맞는 묶음이 있으면 그 이름을 똑같이 쓰고, 없으면 새로 짓습니다.
- weight 는 1~4 정수입니다. 가격, 무료 2차활용처럼 고객 설명의 핵심은 3~4, 보통 2, 세부 사항은 1.

인정 단어
- 묶음마다 최소 하나는 새 원문에 실제로 있는 단어로만 만드세요. 원문을 그대로 쓴 답안은 모든 항목을 인정받아야 합니다.
- 조금 다르게 표현한 답도 인정되도록 묶음을 2~4개 두세요.
- 「캠페인」「영상」「인플루언서」처럼 어디에나 나오는 단어 하나만으로 인정되면 안 됩니다. 그 항목에만 나오는 단어를 쓰거나 두 단어를 묶으세요.

채점 기준은 외부에 공개됩니다. 계정 아이디, 비밀번호, 링크, 직원 이름은 라벨과 단어에 넣지 마세요.
문서의 표지, 출처, 시간 배분표, 페이지 번호는 채점 항목이 아닙니다.
summary 는 무엇이 달라졌는지 어드민에게 알려 주는 한국어 두 문장 이내입니다.`;

type Item = { id: number; section: string; label: string; weight: number; patterns: string[][] };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    // 응시자용 공개 키로는 못 쓰게, 로그인한 어드민인지 확인
    const auth = req.headers.get("Authorization") ?? "";
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return reply({ error: "어드민 로그인이 필요합니다." }, 401);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return reply({ error: "ANTHROPIC_API_KEY 시크릿이 없습니다." }, 500);

    const { examType, areaKey, label, items, failing } = await req.json() as
      { examType: string; areaKey: string; label: string; items: Item[]; failing: number[] };
    const { data: refs, error } = await db.from("exam_references").select("title, area, content").eq("exam_type", examType).order("slot");
    if (error) return reply({ error: "답안지를 읽지 못했습니다: " + error.message }, 500);
    const sources = (refs ?? []).filter((r) => r.area === areaKey || r.area === "*");
    if (!sources.length) return reply({ error: "등록된 답안지가 없습니다." }, 400);

    const parts = [
      `시험 영역: ${label}`,
      ...sources.map((r) => `<답안지 제목="${r.title}">\n${r.content}\n</답안지>`),
      `<지금_채점_기준>\n${items.map((i) => JSON.stringify(i)).join("\n")}\n</지금_채점_기준>`,
    ];
    if (failing?.length) {
      parts.push(`이번에는 다음 번호만 고치세요: ${failing.join(", ")}. 인정 단어가 답안지 원문에서 하나도 맞지 않거나 공개하면 안 되는 내용이 있습니다. ` +
        `원문에 있는 단어로 update 하거나, 원문에 없는 내용이면 remove 하세요. add 는 비워 두세요.`);
    }

    const client = new Anthropic({ maxRetries: 1 });
    const stream = client.beta.messages.stream({
      model: "claude-opus-5-6",
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: parts.join("\n\n") }],
    }, { signal: AbortSignal.timeout(TIME_LIMIT_MS) });
    const msg = await stream.finalMessage();
    if (msg.stop_reason !== "end_turn") return reply({ error: `AI 응답이 끝까지 오지 않았습니다 (${msg.stop_reason}). 다시 시도해 주세요.` }, 502);
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return reply(JSON.parse(text));
  } catch (e) {
    console.error(e);
    if (e instanceof Anthropic.APIUserAbortError) return reply({ error: "시간이 너무 오래 걸려 멈췄습니다. 다시 시도해 주세요." }, 504);
    if (e instanceof Anthropic.AuthenticationError) return reply({ error: "ANTHROPIC_API_KEY 가 올바르지 않습니다." }, 500);
    if (e instanceof Anthropic.RateLimitError) return reply({ error: "AI 사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요." }, 429);
    if (e instanceof Anthropic.APIError) return reply({ error: "AI 호출 실패: " + e.message }, 502);
    return reply({ error: "채점 기준을 만들지 못했습니다: " + (e as Error).message }, 500);
  }
});
