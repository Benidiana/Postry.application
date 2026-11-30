import { PageHeader } from "@/components/common";

const DEPS = [
  ["React / React DOM", "MIT", "UI framework"],
  ["React Router", "MIT", "Routing"],
  ["TanStack Query", "MIT", "Server state"],
  ["Tailwind CSS", "MIT", "Styling"],
  ["shadcn/ui (copied source) + Radix UI", "MIT", "Accessible primitives: dialog, popover, dropdown, hover card, command, sheet, switch"],
  ["cmdk", "MIT", "Command palette"],
  ["Framer Motion (Motion)", "MIT", "Transitions, shared layout, drag reorder"],
  ["Magic UI (patterns only)", "MIT", "Shine-button and border-beam ideas re-implemented in CSS; no package installed"],
  ["lucide-react", "ISC", "Icons"],
  ["date-fns", "MIT", "Calendar date math (custom calendar, no calendar library)"],
  ["sonner", "MIT", "Toasts"],
  ["axios", "MIT", "HTTP"],
  ["@clerk/react", "MIT (SDK)", "Sign-in UI; managed auth service"],
  ["FastAPI / Starlette", "MIT / BSD-3", "Backend"],
  ["Motor / PyMongo", "Apache-2.0", "Database driver"],
  ["cryptography (Fernet)", "Apache-2.0 / BSD", "Encrypting social tokens at rest"],
  ["PyJWT", "MIT", "Session token verification"],
  ["requests", "Apache-2.0", "Platform & storage APIs"],
  ["Playfair Display, Plus Jakarta Sans, JetBrains Mono", "OFL-1.1", "Fonts via Google Fonts"],
];

export default function Licenses() {
  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8" data-testid="licenses-page">
      <PageHeader eyebrow="Commercial use" title="Dependencies & licenses" description="Every third-party component in Postry uses a permissive license. No GPL, AGPL or SSPL code is included." />
      <div className="overflow-hidden rounded-xl border border-[#e6e4df] bg-white/80">
        <table className="w-full text-left text-[13px]">
          <thead className="bg-[#f3f1ec] text-[10px] uppercase tracking-wider text-[#78716C]"><tr><th className="px-4 py-2">Dependency</th><th className="px-4 py-2">License</th><th className="hidden px-4 py-2 sm:table-cell">Used for</th></tr></thead>
          <tbody>{DEPS.map(([n, l, u]) => <tr key={n} className="border-t border-[#f1efe9]"><td className="px-4 py-2.5 font-medium">{n}</td><td className="px-4 py-2.5 font-mono text-xs">{l}</td><td className="hidden px-4 py-2.5 text-[#78716C] sm:table-cell">{u}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-[#A8A29E]">Sample photography comes from Unsplash and Pexels (free licenses) and is only shown in sample data.</p>
    </div>
  );
}
