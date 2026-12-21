import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { FileText, Folder, FolderPlus, Image, Loader2, MoreHorizontal, PenSquare, Search, Trash2, UploadCloud, Video } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { useMedia, usePosts, useRefresh } from "@/lib/queries";
import { EmptyState, LoadingRows, MediaThumb, SampleBadge, StatusPill } from "@/components/common";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const KINDS = [["", "All media", Image], ["image", "Images", Image], ["video", "Videos", Video], ["drafts", "Drafts", FileText]];

function Drafts() {
  const nav = useNavigate();
  const { data, isLoading } = usePosts("status=draft");
  if (isLoading) return <LoadingRows />;
  if (!data?.length) return <EmptyState title="No drafts" body="Drafts from the Writer, Repurpose and Studio collect here. Scheduled posts live on Queue and Calendar." />;
  return (
    <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
      {data.map((p) => (
        <button key={p.id} onClick={() => nav(`/studio?post=${p.id}`)} className="lumen-card mb-4 block w-full break-inside-avoid p-4 text-left" data-testid={`library-draft-${p.id}`}>
          <div className="mb-2 flex items-center gap-2"><StatusPill status={p.status} /><SampleBadge show={p.is_sample} /><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtAgo(p.updated_at)}</span></div>
          <p className="line-clamp-6 whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-[#18181b]">{p.caption || "Untitled"}</p>
        </button>
      ))}
    </div>
  );
}

export default function Library() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [kind, setKindState] = useState(params.get("kind") || "");
  const setKind = (next) => {
    setKindState(next);
    setParams(next ? { kind: next } : {}, { replace: true });
  };
  useEffect(() => {
    setKindState(params.get("kind") || "");
  }, [params]);
  const [folder, setFolder] = useState("");
  const [q, setQ] = useState("");
  const [drag, setDrag] = useState(false);
  const [newFolder, setNewFolder] = useState("");
  const input = useRef(null);
  const { data: folders = [] } = useQuery({ queryKey: ["folders"], queryFn: () => api.get("/folders").then((r) => r.data) });
  const { data: media, isLoading } = useMedia(new URLSearchParams({ kind: kind === "drafts" ? "" : kind, folder_id: folder, q }).toString());
  const done = () => refresh("media", "folders");

  const upload = useMutation({
    mutationFn: async (files) => {
      for (const f of files) {
        const form = new FormData();
        form.append("file", f);
        form.append("folder_id", folder);
        await api.post("/media/upload", form);
      }
    },
    onSuccess: (_, files) => { toast.success(`${files.length} file${files.length > 1 ? "s" : ""} uploaded`); done(); },
    onError: (e) => { toast.error(errorMessage(e)); done(); },
  });
  const createFolder = useMutation({ mutationFn: () => api.post("/folders", { name: newFolder }), onSuccess: () => { setNewFolder(""); done(); }, onError: (e) => toast.error(errorMessage(e)) });
  const move = useMutation({ mutationFn: ({ id, folder_id }) => api.patch(`/media/${id}`, { folder_id }), onSuccess: done });
  const remove = useMutation({ mutationFn: (id) => api.delete(`/media/${id}`), onSuccess: () => { toast.success("Removed from library"); done(); } });
  const compose = (m) => nav(`/studio?media=${m.id}`);
  const onFiles = (list) => { const files = [...list].filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/")); if (files.length) upload.mutate(files); else toast.error("Only images and videos"); };

  return (
    <div className="flex h-full" data-testid="library-page">
      <aside className="hidden w-60 shrink-0 space-y-6 overflow-y-auto border-r border-[#ececee] bg-[#fafafa]/50 p-5 md:block">
        <div><div className="eyebrow mb-1">Content</div><h1 className="text-2xl font-semibold tracking-tight">Content Library</h1></div>
        <ul className="space-y-0.5">
          {KINDS.map(([k, l, I]) => (
            <li key={k}><button onClick={() => { setKind(k); setFolder(""); }} className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] transition-colors", kind === k && !folder ? "bg-white text-[#18181b] shadow-sm" : "text-[#71717a] hover:bg-white/60")} data-testid={`library-kind-${k || "all"}`}><I className="h-3.5 w-3.5" />{l}</button></li>
          ))}
        </ul>
        <div>
          <div className="eyebrow mb-2 text-[10px]">Folders</div>
          <ul className="space-y-0.5">
            {folders.map((f) => (
              <li key={f.id}><button onClick={() => { setFolder(f.id); setKind(""); }} className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] transition-colors", folder === f.id ? "bg-white text-[#18181b] shadow-sm" : "text-[#71717a] hover:bg-white/60")} data-testid={`library-folder-${f.id}`}>
                <Folder className="h-3.5 w-3.5" /><span className="flex-1 truncate text-left">{f.name}</span><span className="font-mono text-[10px]">{f.count}</span></button></li>
            ))}
          </ul>
          {canEdit && (
            <form onSubmit={(e) => { e.preventDefault(); newFolder.trim() && createFolder.mutate(); }} className="mt-2 flex gap-1">
              <input value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="New folder" className="field py-1 text-xs" data-testid="library-new-folder-input" />
              <button className="btn-ghost h-8 w-8 justify-center" data-testid="library-new-folder-button"><FolderPlus className="h-3.5 w-3.5" /></button>
            </form>
          )}
        </div>
      </aside>
      <section className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-8"
        onDragOver={(e) => { e.preventDefault(); canEdit && setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); canEdit && onFiles(e.dataTransfer.files); }}>
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <div className="relative w-64"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#a1a1aa]" /><input value={q} onChange={(e) => setQ(e.target.value)} className="field pl-8 text-xs" placeholder="Search files and tags" data-testid="library-search-input" /></div>
          <select className="field w-40 py-1.5 text-xs md:hidden" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input ref={input} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} data-testid="library-file-input" />
          <button className="btn-primary ml-auto" disabled={!canEdit || upload.isPending} onClick={() => input.current.click()} data-testid="library-upload-button">
            {upload.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />} Upload</button>
        </div>
        {kind === "drafts" ? <Drafts /> : (
          <>
            <div onClick={() => canEdit && input.current.click()} data-testid="media-upload-dropzone"
              className={cn("mb-6 flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed py-6 text-sm transition-colors", drag ? "border-[#71717a] bg-[#f4f4f5] text-[#4c3f91]" : "border-[#e4e4e7] text-[#a1a1aa] hover:border-[#D2C6B9]")}>
              <UploadCloud className="h-4 w-4" /> Drop images or videos here · up to 50 MB each
            </div>
            {isLoading ? <LoadingRows /> : !media?.length ? <EmptyState title="Nothing in here yet" body="Upload brand photography, product shots and videos to reuse across posts." /> : (
              <div className="columns-2 gap-4 lg:columns-3 2xl:columns-4">
                {media.map((m, i) => (
                  <motion.figure key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }}
                    className="group relative mb-4 break-inside-avoid overflow-hidden rounded-xl border border-[#ececee] bg-white" data-testid={`library-media-${m.id}`}>
                    <MediaThumb media={m} className={cn("w-full", i % 3 === 0 ? "aspect-[4/5]" : i % 3 === 1 ? "aspect-square" : "aspect-[4/3]")} />
                    <figcaption className="flex items-center gap-2 px-3 py-2 text-[11px] text-[#71717a]">
                      <span className="flex-1 truncate">{m.filename}</span><SampleBadge show={m.is_sample} />
                      {canEdit && (
                        <DropdownMenu>
                          <DropdownMenuTrigger className="btn-ghost h-6 w-6 justify-center p-0" data-testid={`library-media-menu-${m.id}`}><MoreHorizontal className="h-3.5 w-3.5" /></DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="border-[#ececee] bg-[#ffffff]">
                            <DropdownMenuItem onSelect={() => compose(m)} data-testid={`library-compose-${m.id}`}><PenSquare className="mr-2 h-3.5 w-3.5" />Use in new post</DropdownMenuItem>
                            <DropdownMenuSub><DropdownMenuSubTrigger><Folder className="mr-2 h-3.5 w-3.5" />Move to</DropdownMenuSubTrigger>
                              <DropdownMenuSubContent className="border-[#ececee] bg-[#ffffff]">
                                <DropdownMenuItem onSelect={() => move.mutate({ id: m.id, folder_id: null })}>No folder</DropdownMenuItem>
                                {folders.map((f) => <DropdownMenuItem key={f.id} onSelect={() => move.mutate({ id: m.id, folder_id: f.id })}>{f.name}</DropdownMenuItem>)}
                              </DropdownMenuSubContent></DropdownMenuSub>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-[#18181b]" onSelect={() => remove.mutate(m.id)} data-testid={`library-delete-${m.id}`}><Trash2 className="mr-2 h-3.5 w-3.5" />Remove</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </figcaption>
                    <button onClick={() => compose(m)} className="absolute left-2 top-2 rounded-md bg-[#6e56cf]/90 px-2 py-1 text-[10px] text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">Add to composer</button>
                  </motion.figure>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
