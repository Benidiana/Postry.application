import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { useChannels, usePosts, useVoice } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { getWorkspaceId } from "@/lib/api";

export function OnboardingChecklist() {
  const key = `postry.onboarding.hidden.${getWorkspaceId()}`;
  const [hidden, setHidden] = useState(localStorage.getItem(key) === "1");
  const { data: channels = [] } = useChannels();
  const { data: voice } = useVoice();
  const { data: posts = [] } = usePosts("status=draft,scheduled,published,failed");
  const own = posts.filter((p) => !p.is_sample);
  const steps = [
    ["Teach Postry your voice", "/voice", (voice?.examples || []).length > 0],
    ["Write your first draft", "/writer", own.length > 0],
    ["Schedule a post", "/studio", own.some((p) => ["scheduled", "published"].includes(p.status))],
    ["Connect a real channel", "/channels", channels.some((c) => !c.is_sample)],
  ];
  const done = steps.filter((s) => s[2]).length;
  if (hidden || done === steps.length) return null;
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="ai-ring mb-6 rounded-2xl bg-white/85 p-5" data-testid="onboarding-checklist">
      <div className="flex items-center gap-3">
        <div className="text-[15px] font-semibold">Set up your studio</div>
        <span className="font-mono text-xs text-[#2f3d6b]">{done}/{steps.length}</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#ececee]"><motion.div className="h-full rounded-full bg-[#2f3d6b]" initial={{ width: 0 }} animate={{ width: `${(done / steps.length) * 100}%` }} transition={{ duration: 0.8 }} /></div>
        <button className="btn-ghost h-7 w-7 justify-center p-0" onClick={() => { localStorage.setItem(key, "1"); setHidden(true); }} data-testid="onboarding-dismiss"><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map(([t, to, ok], i) => (
          <Link key={t} to={to} className={cn("flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] transition-colors", ok ? "border-[#d5e8dc] bg-[#eef6f2]/60 text-[#1f6b45]" : "border-[#ececee] bg-[#ffffff] hover:border-[#e4e4e7]")} data-testid={`onboarding-step-${i}`}>
            <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px]", ok ? "border-[#1f6b45] bg-[#1f6b45] text-white" : "border-[#D9CFC4] text-[#a1a1aa]")}>{ok ? <Check className="h-3 w-3" /> : i + 1}</span>
            {t}
          </Link>
        ))}
      </div>
    </motion.section>
  );
}
