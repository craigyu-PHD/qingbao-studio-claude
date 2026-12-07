import {
  Document,
  Paragraph,
  TextRun,
  Packer,
  AlignmentType,
  HeadingLevel,
  ExternalHyperlink,
  PageBreak,
  Header,
  Footer,
  PageNumber,
} from "docx";
import { submission, paragraphs, RUBRIC, today, safeUrl } from "./core.mjs";
import { aiSupportedSources, qualityStatus } from "./workflow-state.mjs";

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const bodyFont = "Noto Serif CJK TC";
const line = (text, options = {}) =>
  new Paragraph({
    children: [new TextRun({ text: String(text), font: bodyFont })],
    ...options,
  });
const heading = (text) =>
  line(text, {
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 260, after: 140 },
  });

/** Generates an actual OOXML package, never HTML renamed as .docx. */
export function createWordDocument(d, mode = "review") {
  if (!["review", "submission"].includes(mode))
    throw new Error("不支援的匯出格式。");
  if (!d.title.trim() || !d.body.trim())
    throw new Error("請先填寫標題與正文，再匯出 Word。");
  const bodySize = Math.round((d.bodyFontSize || 16) * 1.5);
  const report = submission(d);
  if (mode === "submission" && !report.ready)
    throw new Error(
      d.collaboration?.enabled
        ? "尚未完成目前稿件的 AI 檢核與使用者最終確認，請先完成流程，或改匯出審閱版。"
        : "尚未通過投稿閘門。請完成阻斷修正、人工評量及核對聲明，或改匯出審閱版。",
    );
  const ai = d.collaboration?.enabled === true,
    supported = aiSupportedSources(d);
  const children = [];
  if (mode === "review")
    children.push(
      line(
        ai
          ? report.ready
            ? "審閱紀錄｜AI 檢核與使用者最終確認已完成；不是事實認證或報社採用保證"
            : "審閱草稿｜AI 檢核或最終確認尚未完成，不可視為已核實稿"
          : report.ready
            ? "審閱紀錄｜已完成使用者人工評量，不代表報社採用"
            : "審閱草稿｜尚未完成正式投稿審查，不可視為已核實稿",
        { spacing: { after: 240 } },
      ),
    );
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 80, after: 360 },
      children: [
        new TextRun({ text: d.title, font: bodyFont, bold: true, size: 36 }),
      ],
    }),
  );
  for (const [index, p] of paragraphs(d.body).entries()) {
    const sectionTitle = index % 2 === 0 ? d.sectionHeadings?.[Math.floor(index / 2)]?.trim() : '';
    if (sectionTitle) children.push(new Paragraph({
      spacing: { before: 200, after: 100 }, keepNext: true,
      children: [new TextRun({ text: sectionTitle, font: bodyFont, bold: true, size: Math.round(bodySize * 1.1) })],
    }));
    children.push(
      line(p, {
        alignment: AlignmentType.JUSTIFIED,
        indent: { firstLine: bodySize * 20 },
        spacing: { after: 160, line: 360 },
        widowControl: true,
      }),
    );
  }
  if (mode === "review") {
    children.push(
      new Paragraph({ children: [new PageBreak()] }),
      heading("事實查核與參考資料"),
    );
    children.push(
      line(
        `專欄：${d.column}　匯出日期：${today()}（臺北）　正文：${report.words}字／${report.paragraphs}段`,
      ),
    );
    children.push(
      line(
        "字數口徑：中文字、其他文字及數字逐字計算；不含標點、空白、標題或本附錄。來源等級與人工勾選不代表網站獨立證實。",
      ),
    );
    const sources = d.sources.filter((s) => s.status !== "excluded");
    if (!sources.length) children.push(line("尚未整理可用來源。"));
    for (const [i, s] of sources.entries()) {
      children.push(heading(`[${i + 1}] ${s.title || "未命名來源"}`));
      children.push(
        line(
          `發布機構：${s.publisher || "未填"}　日期：${s.date || "未填"}　來源等級：${s.tier}`,
        ),
      );
      children.push(
        line(
          `狀態：${{ verified: "使用者已人工核對", conflict: "資料有矛盾", pending: "待核對" }[s.status] || "待核對"}`,
        ),
      );
      if (safeUrl(s.url))
        children.push(
          new Paragraph({
            children: [
              new ExternalHyperlink({
                link: safeUrl(s.url),
                children: [
                  new TextRun({ text: s.url, style: "Hyperlink", size: 20 }),
                ],
              }),
            ],
          }),
        );
      children.push(line(`原文摘錄：${s.excerpt || "未填"}`));
      children.push(line(`人工核對紀錄：${s.verificationNote || "未填"}`));
      if (supported.has(s.id))
        children.push(
          line(`AI 對照支持（非人工核對）：${supported.get(s.id)}`),
        );
    }
    children.push(heading("原子命題與證據對照"));
    if (!d.claims.length) children.push(line("尚未建立命題。"));
    d.claims.forEach((c, i) => {
      const refs = c.sourceIds
        .map((id) => sources.findIndex((s) => s.id === id))
        .map((n) => (n >= 0 ? `[${n + 1}]` : "[來源已排除或遺失]"))
        .join("、");
      children.push(
        line(
          `${i + 1}. 【${c.kind}${c.contested ? "／高爭議" : ""}】${c.text}　依據：${refs || "尚未連結來源"}`,
        ),
      );
    });
    children.push(heading("查重紀錄"));
    children.push(
      line(
        `風險：${{ pending: "未完成", low: "低", medium: "中", high: "高" }[d.duplicate.risk]}　查詢日期：${d.duplicate.checkedAt || "未填"}`,
      ),
    );
    children.push(
      line(`查詢詞：${d.duplicate.query || "未填"}`),
      line(`檢索網址：${d.duplicate.urls || "未填"}`),
      line(`依據：${d.duplicate.note || "未填"}`),
    );
    children.push(heading("投稿前檢核"));
    children.push(
      line(
        `規則掃描：${report.blocking.length}項阻斷，${report.warnings.length}項提醒。掃描僅檢查可計算規則，不是事實真偽或AI比例判定。`,
      ),
    );
    report.issues.forEach((x) =>
      children.push(
        line(
          `【${x.severity === "block" ? "須修正" : "提醒"}】${x.message}${x.advice ? ` ${x.advice}` : ""}`,
        ),
      ),
    );
    if (ai) {
      const q = d.collaboration.quality,
        status = qualityStatus(d);
      children.push(heading("AI 品質檢核與使用者確認"));
      children.push(
        line(
          "作者規範：林疋愔個人學術寫作反生成慣性融合版 v4.0。分數僅評文章編輯品質，不評政治人物、政策或立場；不代表事實真偽機率。",
        ),
      );
      children.push(
        line(
          `使用者最終確認：${report.ready ? "已確認目前稿件" : "尚未完成或已失效"}。大綱、文章與來源更動後需重新檢核與確認。`,
        ),
      );
      if (q) {
        children.push(
          line(`AI 服務：${q.provider}　模型：${q.model}　審查時間：${q.date}`),
        );
        children.push(
          line(
            `審查與目前稿件一致：${status.current ? "是" : "否，以下為舊版紀錄"}　搜尋執行紀錄：${q.searched ? "有" : "未確認"}`,
          ),
        );
        children.push(line(`審查摘要與限制：${q.result.summary}`));
        for (const [key, name, max] of RUBRIC)
          children.push(line(`${name}：${q.result.scores[key]}／${max}`));
        children.push(
          line(
            `總分：${status.total}／100。${d.mode === "strict" ? "嚴格" : "均衡"}模式門檻：${status.threshold}分；此分數由 AI 產生，不是人工評量。`,
          ),
        );
        q.result.findings.forEach((f) =>
          children.push(
            line(
              `【${f.severity === "block" ? "須修正" : "提醒"}】${f.area}${f.paragraph ? `／第${f.paragraph}段` : ""}：${f.message}　建議：${f.advice}`,
            ),
          ),
        );
        children.push(heading("AI 來源對照紀錄"));
        q.result.sourceChecks.forEach((c) => {
          const s = sources.find((s) => s.id === c.id);
          children.push(
            line(
              `${s?.title || c.id}：${{ supported: "AI 對照支持", partial: "部分支持", conflict: "資料衝突", unverified: "未能核實" }[c.status]}`,
            ),
          );
          children.push(line(`依據與限制：${c.evidence}`));
          if (safeUrl(c.url)) children.push(line(`原文：${safeUrl(c.url)}`));
        });
      } else
        children.push(line("尚無 AI 審查紀錄，不能把規則掃描等同於內容查核。"));
    } else {
      children.push(heading("人工編輯評量"));
      children.push(
        line(
          `審閱者：${d.review.reviewer || "尚未填寫"}　審閱與目前稿件一致：${report.reviewed ? "是" : "尚未完成或已失效"}`,
        ),
      );
      for (const [key, name, max] of RUBRIC)
        children.push(
          line(
            `${name}：${Number.isFinite(d.review.scores[key]) ? d.review.scores[key] : "未評"}／${max}`,
          ),
        );
      children.push(
        line(
          `總分：${report.completeScores ? report.total : "尚未完成"}／100。嚴格投稿門檻為91分；分數由使用者人工評定。`,
        ),
      );
      children.push(line(`審查依據：${d.review.note || "尚未填寫"}`));
    }
  }
  const section = {
    properties: {
      page: {
        size: { width: 11906, height: 16838 },
        margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 },
      },
    },
    children,
  };
  if (mode === "review") {
    section.headers = {
      default: new Header({
        children: [
          line("青報寫作室　／　審閱工作稿", { spacing: { after: 80 } }),
        ],
      }),
    };
    section.footers = {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                children: ["第 ", PageNumber.CURRENT, " 頁"],
                size: 20,
              }),
            ],
          }),
        ],
      }),
    };
  }
  return new Document({
    creator: "青報寫作室",
    title: d.title,
    description:
      mode === "submission"
        ? "標題與正文；不含工作台資料"
        : "附來源、命題與清楚區分 AI／人工檢核的審閱紀錄",
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: bodyFont, hAnsi: bodyFont, eastAsia: bodyFont },
            size: bodySize,
          },
          paragraph: { spacing: { after: 160, line: 360 } },
        },
      },
      paragraphStyles: [
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { bold: true, size: 28, font: bodyFont },
          paragraph: { keepNext: true },
        },
      ],
    },
    sections: [section],
  });
}
export async function exportWord(d, mode = "review") {
  const name = `${safeFilename(d.title)}_${mode === "submission" ? "投稿版" : "審閱版"}_${today()}.docx`;
  // Request the destination while the user gesture is still active; browsers without
  // this API use their normal download location and never claim a Desktop save.
  let handle;
  if (
    typeof window !== "undefined" &&
    window.top === window &&
    window.showSaveFilePicker
  ) {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        startIn: "desktop",
        types: [
          { description: "Word 文件", accept: { [DOCX_MIME]: [".docx"] } },
        ],
      });
    } catch (e) {
      if (e.name === "AbortError") throw Error("已取消儲存。");
      if (e.name !== "SecurityError" && e.name !== "NotAllowedError") throw e;
    }
  }
  const blob = await Packer.toBlob(createWordDocument(d, mode));
  if (handle) {
    const stream = await handle.createWritable();
    await stream.write(blob);
    await stream.close();
    return "saved";
  }
  downloadBlob(blob, name);
  return "downloaded";
}
export function toMarkdown(d) {
  if (!d.title?.trim() || !d.body?.trim()) throw new Error('請先填寫標題與正文，再匯出 Markdown。');
  const blocks = [`# ${d.title.trim()}`];
  for (const [index, paragraph] of paragraphs(d.body).entries()) {
    const heading = index % 2 === 0 ? d.sectionHeadings?.[Math.floor(index / 2)]?.trim() : '';
    if (heading) blocks.push(`## ${heading}`);
    blocks.push(paragraph);
  }
  // 文末附參考來源超連結（不列入正文八段與四小標）。
  const sources = (d.sources || []).filter(s => s.status !== 'excluded' && safeUrl(s.url));
  if (sources.length) blocks.push('---', '**參考來源**', sources.map((s, i) => `${i + 1}. [${String(s.title || s.url).replace(/[\[\]]/g, '')}](${safeUrl(s.url)})${s.publisher ? `　${s.publisher}` : ''}${s.date ? `　${s.date}` : ''}`).join('\n'));
  return blocks.join('\n\n') + '\n';
}

export async function saveBlob(blob, name, mime = blob.type || 'application/octet-stream') {
  let handle;
  if (typeof window !== 'undefined' && window.top === window && window.showSaveFilePicker) {
    try {
      handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: name.endsWith('.md') ? 'Markdown 文件' : '文件', accept: { [mime]: [name.slice(name.lastIndexOf('.'))] } }] });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('已取消儲存。');
      if (e.name !== 'SecurityError' && e.name !== 'NotAllowedError') throw e;
    }
  }
  if (handle) {
    const stream = await handle.createWritable();
    await stream.write(blob);
    await stream.close();
    return 'saved';
  }
  downloadBlob(blob, name);
  return 'downloaded';
}

export async function exportMarkdown(d) {
  const name = `${safeFilename(d.title)}_${today()}.md`;
  return saveBlob(new Blob([toMarkdown(d)], { type: 'text/markdown;charset=utf-8' }), name, 'text/markdown');
}
export function safeFilename(s) {
  return (
    (s || "未命名稿件")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .trim()
      .slice(0, 70) || "未命名稿件"
  );
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function exportBackup(library) {
  downloadBlob(
    new Blob([JSON.stringify(library, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
    `青報寫作室_工作備份_${today()}.json`,
  );
}
export async function extractFile(file) {
  if (file.size > 5 * 1024 * 1024)
    throw new Error("單一檔案不可超過5 MB；請分段匯入。");
  const ext = file.name.split(".").at(-1)?.toLowerCase();
  let text;
  if (ext === "txt" || ext === "md") text = await file.text();
  else if (ext === "docx") {
    const [{ default: JSZip }, mammothModule] = await Promise.all([
      import("jszip"),
      import("mammoth/mammoth.browser.js"),
    ]);
    const data = await file.arrayBuffer(),
      zip = await JSZip.loadAsync(data);
    const entries = Object.values(zip.files);
    const expanded = entries.reduce(
      (n, f) => n + (f._data?.uncompressedSize || 0),
      0,
    );
    if (
      entries.length > 1000 ||
      expanded > 20 * 1024 * 1024 ||
      !zip.file("word/document.xml")
    )
      throw new Error("Word 檔案內容異常、展開後過大或不是有效的 DOCX。");
    const xml = await zip.file("word/document.xml").async("string");
    if (/<!DOCTYPE|<!ENTITY/i.test(xml))
      throw new Error("Word 檔案包含不支援的XML宣告。");
    const mammoth = mammothModule.default || mammothModule;
    text = (await mammoth.extractRawText({ arrayBuffer: data })).value;
  } else throw new Error("僅支援 TXT、MD 與 DOCX；不支援舊版 DOC 或 PDF。");
  if (!text.trim()) throw new Error("檔案沒有可匯入的文字。");
  if (text.length > 60000)
    throw new Error("文字超過60,000字元，請分段整理後匯入。");
  return text.replace(/\r\n/g, "\n");
}
