"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import * as repo from "@/lib/growth-db/ad-report-repository";
import { AdPlatform, AdReport } from "@/lib/growth-db/ad-report-types";
import { analyzeCampaigns, compareAdReports, compareGrowthMetrics, findPreviousAdReport } from "@/lib/growth-db/ad-report-analysis";
import { MonthlyMetrics } from "@/lib/growth-db/types";

interface AdReportAIPanelProps {
  storeId: string;
  platform: AdPlatform;
  report: AdReport;
  history: AdReport[];
  monthlyHistory: MonthlyMetrics[];
  onSaved: (aiResult: string) => void;
}

type Status = "idle" | "streaming" | "saving" | "done" | "error";
type EditStatus = "idle" | "saving" | "saved";

export default function AdReportAIPanel({ storeId, platform, report, history, monthlyHistory, onSaved }: AdReportAIPanelProps) {
  const [status, setStatus] = useState<Status>(report.aiResult ? "done" : "idle");
  const [streamText, setStreamText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [editedText, setEditedText] = useState(report.aiResult ?? "");
  const [editStatus, setEditStatus] = useState<EditStatus>("idle");
  // AI分析生成時に、実際に把握してる背景（クリエイティブ変更・配信層の重複など）を
  // 伝えられるようにする任意入力。保存はせず、生成の都度その場で使うだけでよい。
  const [staffNote, setStaffNote] = useState("");

  // 月・プラットフォームの切り替えやAI生成完了で report.aiResult が変わったら編集欄も追従させる
  useEffect(() => {
    setEditedText(report.aiResult ?? "");
    setEditStatus("idle");
  }, [report.aiResult]);

  const runAnalysis = useCallback(async () => {
    setStatus("streaming");
    setStreamText("");
    setErrorMsg("");

    try {
      const previousReport = findPreviousAdReport(history, report);
      const comparison = compareAdReports(report, previousReport);
      const campaignAnalysis = analyzeCampaigns(report.campaigns, previousReport?.campaigns ?? []);
      const growthComparison = compareGrowthMetrics(monthlyHistory, report.yearMonth);

      const res = await fetch("/api/growth-db/ad-report-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report, comparison, campaignAnalysis, growthComparison, staffNote }),
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let full = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += decoder.decode(value, { stream: true });
        setStreamText(full);
      }

      setStatus("saving");
      await repo.upsertAdReport(storeId, report.yearMonth, platform, { aiResult: full }, report.category);
      setStatus("done");
      onSaved(full);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "不明なエラー");
      setStatus("error");
    }
  }, [storeId, platform, report, history, monthlyHistory, onSaved, staffNote]);

  const saveEdit = useCallback(async () => {
    setEditStatus("saving");
    await repo.upsertAdReport(storeId, report.yearMonth, platform, { aiResult: editedText }, report.category);
    setEditStatus("saved");
    onSaved(editedText);
    setTimeout(() => setEditStatus("idle"), 2000);
  }, [storeId, platform, report.yearMonth, report.category, editedText, onSaved]);

  const isBusy = status === "streaming" || status === "saving";
  const isDirty = editedText !== (report.aiResult ?? "");

  return (
    <div className="card-luxury p-5 ad-report-print-hide mb-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs font-medium text-gray-400 tracking-wide flex items-center gap-1.5">
          <Sparkles size={14} strokeWidth={2} />
          AI運用状況分析（Gemini）
        </p>
        <button
          onClick={runAnalysis}
          disabled={isBusy}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-60"
          style={{ background: "linear-gradient(135deg, #C4788A 0%, #A85E74 100%)" }}
        >
          {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} strokeWidth={2} />}
          {status === "streaming" ? "生成中..." : status === "saving" ? "保存中..." : report.aiResult ? "再生成" : "AI分析を生成"}
        </button>
      </div>

      {!isBusy && (
        <div className="mt-3">
          <p className="text-xs text-gray-400 mb-1.5">
            運用担当者として把握してる背景があれば書いてください（任意。クリエイティブを変更した、配信層が重複してきている、等）
          </p>
          <textarea
            value={staffNote}
            onChange={(e) => setStaffNote(e.target.value)}
            rows={2}
            placeholder="例: 先月から配信画像を変更した／配信動画を見てる層が被ってきている"
            className="w-full text-xs text-charcoal-700 leading-relaxed rounded-xl border border-gray-200 p-3 focus:outline-none focus:border-[#C4788A]"
          />
        </div>
      )}

      {status === "error" && <p className="text-xs text-red-500 mt-3">{errorMsg}</p>}

      {status === "streaming" && streamText && (
        <div className="mt-3 max-h-40 overflow-y-auto rounded-xl bg-gray-50 p-3">
          <p className="text-xs text-gray-500 whitespace-pre-wrap">{streamText}</p>
        </div>
      )}

      {!isBusy && (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-xs text-gray-400">
              AI分析を生成しなくても、ここに直接文章を書いて保存できます（"## 提案" 以降が提案バッジ側に表示されます）
            </p>
          </div>
          <textarea
            value={editedText}
            onChange={(e) => setEditedText(e.target.value)}
            rows={6}
            placeholder="運用状況の分析文章をここに直接入力できます"
            className="w-full text-xs text-charcoal-700 leading-relaxed rounded-xl border border-gray-200 p-3 focus:outline-none focus:border-[#C4788A]"
          />
          <div className="flex justify-end mt-2">
            <button
              onClick={saveEdit}
              disabled={!isDirty || editStatus === "saving"}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-charcoal-700 border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
            >
              {editStatus === "saving" && <Loader2 size={13} className="animate-spin" />}
              {editStatus === "saved" && <Check size={13} />}
              {editStatus === "saving" ? "保存中..." : editStatus === "saved" ? "保存しました" : "編集内容を保存"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
