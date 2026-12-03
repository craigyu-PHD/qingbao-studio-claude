import { z } from "zod";
export const selectionSchema = z
  .object({
    start: z.number().int().min(0).max(60000),
    end: z.number().int().min(1).max(60000),
    text: z.string().min(1).max(16000),
  })
  .strict();
export function replaceSelection(body, selection, replacement) {
  const s = selectionSchema.parse(selection);
  if (s.end <= s.start || body.slice(s.start, s.end) !== s.text)
    throw Error("圈選內容已變更，請重新圈選；原稿未覆寫。");
  if (
    typeof replacement !== "string" ||
    !replacement.trim() ||
    replacement.length > 16000
  )
    throw Error("修訂文字不完整或過長。");
  const next = body.slice(0, s.start) + replacement + body.slice(s.end);
  if (next.length > 60000) throw Error("修訂後超過稿件容量，原稿未覆寫。");
  return next;
}
