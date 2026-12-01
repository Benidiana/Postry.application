import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "";
export const API = `${BACKEND_URL}/api`;

let tokenGetter = async () => null;
let workspaceId = localStorage.getItem("postry.workspace") || "";

export const setTokenGetter = (fn) => { tokenGetter = fn; };
export const setWorkspaceId = (id) => {
  workspaceId = id || "";
  if (id) localStorage.setItem("postry.workspace", id);
};
export const getWorkspaceId = () => workspaceId;

export const authHeaders = async () => {
  const token = await tokenGetter();
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(workspaceId ? { "X-Workspace-Id": workspaceId } : {}),
  };
  if (process.env.NODE_ENV === "development" && localStorage.getItem("postry.devAuth") === "1") {
    headers["X-Dev-Role"] = localStorage.getItem("postry.devRole") || "owner";
  }
  return headers;
};

export const api = axios.create({ baseURL: API });
api.interceptors.request.use(async (config) => {
  Object.assign(config.headers, await authHeaders());
  return config;
});

api.interceptors.response.use((res) => {
  if (res.config.url?.startsWith("/ai/") && res.config.method === "post") window.dispatchEvent(new Event("postry:ai-used"));
  return res;
}, (err) => {
  if (err?.response?.status === 402) window.dispatchEvent(new CustomEvent("postry:upgrade", { detail: err.response.data?.detail }));
  return Promise.reject(err);
});

export const errorMessage = (err, fallback = "Something went wrong") => {
  const d = err?.response?.data?.detail;
  if (!d) return err?.message || fallback;
  if (typeof d === "string") return d;
  if (d.errors) return `${d.message}: ${d.errors.join(" ")}`;
  if (d.message) return d.message;
  if (Array.isArray(d)) return d.map((x) => x.msg).join(", ");
  return fallback;
};

export const validationErrors = (err) => err?.response?.data?.detail?.errors || [];

export const mediaFileUrl = (mediaId) => `${API}/media/${mediaId}/file`;

// Streams an SSE endpoint, calling onDelta with each text chunk; resolves with the full text.
export async function streamAI(path, body, onDelta, signal) {
  const result = await streamAssistant(path, body, {
    onDelta: (full, delta) => onDelta?.(full, delta),
  }, signal);
  return result.text;
}

// Rich assistant SSE: text, artifacts, images, sources, status.
export async function streamAssistant(path, body, handlers = {}, signal) {
  const {
    onDelta,
    onArtifact,
    onImage,
    onSources,
    onStatus,
  } = handlers;
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 402) window.dispatchEvent(new CustomEvent("postry:upgrade", { detail: data.detail }));
    throw new Error(typeof data.detail === "string" ? data.detail : "AI request failed");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  const artifacts = [];
  let sources = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop();
    for (const ev of events) {
      const dataLines = ev.split("\n").filter((line) => line.startsWith("data:"));
      if (!dataLines.length) continue;
      const payload = dataLines.map((line) => line.slice(5).trimStart()).join("\n").trim();
      if (!payload || payload === "[DONE]") continue;
      let msg;
      try {
        msg = JSON.parse(payload);
      } catch {
        continue;
      }
      if (msg.error) throw new Error(msg.error);
      if (msg.status) onStatus?.(msg.status);
      if (msg.delta) {
        full += msg.delta;
        onDelta?.(full, msg.delta);
      }
      if (msg.artifact) {
        artifacts.push(msg.artifact);
        onArtifact?.(msg.artifact, artifacts);
      }
      if (msg.image) {
        onImage?.(msg.image);
        // Raw base64 preview before server persists media_id artifact
        if (msg.image.data && !msg.image.media_id) {
          const preview = {
            type: "image",
            title: "Generated image",
            preview_data_url: `data:${msg.image.mime_type || "image/png"};base64,${msg.image.data}`,
          };
          artifacts.push(preview);
          onArtifact?.(preview, artifacts);
        }
      }
      if (msg.sources) {
        sources = msg.sources;
        onSources?.(sources);
      }
    }
  }
  if (!full.trim() && !artifacts.length) {
    throw new Error("AI returned an empty answer. Try again in a moment.");
  }
  window.dispatchEvent(new Event("postry:ai-used"));
  return { text: full, artifacts, sources };
}
