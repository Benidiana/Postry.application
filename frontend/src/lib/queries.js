import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

const get = (url) => api.get(url).then((r) => r.data);

export const useChannels = () => useQuery({ queryKey: ["channels"], queryFn: () => get("/channels") });
export const usePlatforms = () => useQuery({ queryKey: ["platforms"], queryFn: () => get("/platforms"), staleTime: 600000 });
export const usePosts = (params = "") => useQuery({ queryKey: ["posts", params], queryFn: () => get(`/posts${params ? `?${params}` : ""}`) });
export const useMedia = (params = "") => useQuery({ queryKey: ["media", params], queryFn: () => get(`/media${params ? `?${params}` : ""}`) });
export const useVoice = () => useQuery({ queryKey: ["voice"], queryFn: () => get("/voice") });
export const useAIStatus = () => useQuery({ queryKey: ["ai-status"], queryFn: () => get("/ai/status") });

export function useRefresh() {
  const qc = useQueryClient();
  return (...keys) => keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}

export const refreshPosts = (refresh) => refresh("posts", "overview", "notifications");
