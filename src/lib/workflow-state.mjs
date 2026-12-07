import { z } from "zod";

const str = (max = 4000) => z.string().max(max);
import { QUALITY_WEIGHTS, QUALITY_STANDARD_VERSION, qualitySchema, evaluateQuality, supportedSourceChecks } from './quality-review.mjs';
export { QUALITY_WEIGHTS, qualitySchema } from './quality-review.mjs';
export const workflowSchema = z.object({
  enabled: z.literal(true),
  purpose: z
    .enum(["找主題", "找資料", "撰寫文章", "修改原稿"])
    .default("找主題"),
  request: str(60000).default(""),
  days: z.number().int().min(1).max(365).default(30),
  audience: str(500).default("一般公共議題讀者"),
  briefApproved: str(100).default(""),
  topicApproved: str(100).default(""),
  outlineApproved: str(100).default(""),
  planningVersion: z.literal(2).optional(),
  researchFor: str(100).default(""),
  researchResult: str(120000).default(""),
  researchSearched: z.boolean().default(false),
  researchCitations: z
    .array(z.object({ title: str(500), url: str(2000) }))
    .max(100)
    .default([]),
  // 作者在對話裡交代過的要求（例如「題目不要有冒號」）；之後每個任務都帶入，不必重講。
  authorNotes: z.array(str(500)).max(12).default([]),
  draftFor: str(100).default(""),
  finalAccepted: str(100).default(""),
  quality: z
    .object({
      signature: str(100),
      date: str(50),
      provider: str(80),
      model: str(100),
      searched: z.boolean(),
      citations: z
        .array(z.object({ title: str(500), url: str(2000) }))
        .max(100),
      result: qualitySchema,
    })
    .nullable()
    .default(null),
});
export const emptyWorkflow = () => workflowSchema.parse({ enabled: true });

// These stable content fingerprints invalidate approvals; they are not security credentials.
export function contentHash(value) {
  // Approval signatures must survive JSON/schema round-trips. Object key insertion order is not semantic content.
  const canonical = (v) =>
    Array.isArray(v)
      ? v.map(canonical)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canonical(v[k])]),
          )
        : v;
  const text = JSON.stringify(canonical(value));
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return (
    (a >>> 0).toString(16).padStart(8, "0") +
    (b >>> 0).toString(16).padStart(8, "0")
  );
}
const brief = (d) => [
  d.collaboration?.purpose,
  d.collaboration?.request,
  d.collaboration?.days,
  d.collaboration?.audience,
  d.column,
];
export const briefSignature = (d) => contentHash(brief(d));
export const topicSignature = (d) =>
  contentHash([
    brief(d),
    d.topic,
    d.eventDate,
    d.conflict,
    d.sources,
    d.duplicate,
  ]);
export const planSignature = (d) =>
  contentHash([
    topicSignature(d),
    d.thesis,
    d.concepts,
    d.claims,
    d.outline,
    d.sectionHeadings || [],
    d.minWords,
    d.maxWords,
    d.mode,
    ...(d.collaboration?.planningVersion === 2 ? [2, d.title] : []),
  ]);
export const articleSignature = (d) =>
  contentHash([planSignature(d), d.title, d.body, d.demo]);
export function qualityStatus(d) {
  const q = d.collaboration?.quality;
  const current = !!q && q.result.standardVersion === QUALITY_STANDARD_VERSION && q.signature === articleSignature(d);
  const result = q?.result;
  const total = result
    ? Object.keys(QUALITY_WEIGHTS).reduce(
        (sum, k) =>
          sum + (Number.isFinite(result.scores[k]) ? result.scores[k] : 0),
        0,
      )
    : 0;
  const threshold = d.mode === "strict" ? 91 : 87;
  const evidenceReview = evaluateQuality(d, result, { searched: !!q?.searched, citations: q?.citations || [] });
  return {
    ...evidenceReview,
    readyForSubmission: current && total >= threshold && evidenceReview.readyForSubmission,
    current,
    total,
    threshold,
    result,
    searched: !!q?.searched,
    passed:
      current &&
      !!q?.searched &&
      q.citations.length > 0 &&
      total >= threshold &&
      evidenceReview.readyForSubmission,
  };
}
export function aiSupportedSources(d) {
  if (!qualityStatus(d).current || !d.collaboration.quality.searched)
    return new Map();
  const q = d.collaboration.quality;
  return new Map(supportedSourceChecks(d, q.result, q.citations).map(c => [c.id, c.evidence]));
}
export function workflowStatus(d, blockingCount = 0) {
  const w = d.collaboration || emptyWorkflow();
  const defined = !!w.request.trim() && w.briefApproved === briefSignature(d);
  const selected =
    defined &&
    !!d.topic.trim() &&
    !!d.conflict.trim() &&
    d.sources.some((s) => s.status !== "excluded") &&
    w.topicApproved === topicSignature(d);
  const planned =
    selected &&
    !!d.thesis.trim() &&
    (w.planningVersion !== 2 || (!!d.title.trim() && d.sectionHeadings?.length === 4)) &&
    d.outline.length === 8 &&
    d.outline.every((p) => p.note.trim()) &&
    w.outlineApproved === planSignature(d);
  const drafted =
    planned &&
    !!d.title.trim() &&
    !!d.body.trim() &&
    w.draftFor === planSignature(d);
  const quality = qualityStatus(d);
  const reviewed = drafted && quality.passed && blockingCount === 0;
  const accepted =
    reviewed && w.finalAccepted === articleSignature(d) && !d.demo;
  const done = [defined, selected, planned, drafted, reviewed, accepted];
  const weights = [10, 25, 20, 20, 15, 10];
  const percent = done.reduce((n, v, i) => n + (v ? weights[i] : 0), 0);
  return {
    done,
    percent,
    defined,
    selected,
    planned,
    drafted,
    reviewed,
    accepted,
    quality,
  };
}
export function actionProblem(d, action) {
  if (!d.collaboration?.enabled) return "請先啟用本篇 AI 協作流程。";
  if (action === "discuss") return "";
  if (action === "research")
    return d.collaboration.request.trim() ? "" : "請輸入研究需求。";
  const s = workflowStatus(d);
  if (!s.defined) return "先寫下寫作目的，並按「確認目標」。";
  if (
    action === "compose" &&
    (!s.selected || d.collaboration.researchFor !== briefSignature(d))
  )
    return "請先依目前需求選定具有來源的候選主題。";
  if (action === "outline" && !s.selected)
    return "請先選定研究事件並確認證據範圍。";
  if (
    action === "revise" &&
    s.selected &&
    d.body.trim() &&
    d.collaboration.draftFor === planSignature(d)
  )
    return "";
  if (["draft", "revise"].includes(action) && !s.planned)
    return "大綱尚未獲你核准，或核准後材料已變更；請先確認最新大綱。";
  if (action === "quality" && !s.drafted)
    return "請先完成目前核准大綱的正文，再執行品質檢核。";
  return "";
}
