export interface ZoonieUser {
  id: string;
  full_name: string;
  username: string;
  email: string | null;
  email_verified: boolean;
  is_guest: boolean;
  created_at: string;
  recovery_key_hint: string | null;
  recovery_key_confirmed: boolean;
}

export interface InitCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface InitStatusResponse {
  ready: boolean;
  checks: InitCheck[];
  installed_model_count: number;
  offline_mode: boolean;
}

export interface ConversationItem {
  id: string;
  title: string;
  project_id: string | null;
  model_name: string | null;
  is_pinned: boolean;
  is_archived: boolean;
  date_bucket: string;
  created_at: string;
  updated_at: string;
}

export interface RagSource {
  file_id: string;
  filename: string;
  chunk_index: number;
  content: string;
  score: number;
}

export interface ChatMediaArtifact {
  kind: "image" | "video";
  item: {
    id: string;
    filename: string;
    url: string;
    prompt: string;
    engine: string;
    width: number;
    height: number;
    duration_sec?: number;
    scenes?: Array<{ title: string; caption: string; visual: string }>;
  };
}

export interface ChatCodeCanvas {
  workspace: string;
  files: Array<{ path: string; content: string }>;
}

export interface WebSource {
  title: string;
  url: string;
  snippet: string;
}

export interface WebImage {
  url: string;
  thumbUrl: string;
  title: string;
  sourceUrl: string;
  sourceLabel?: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model_name?: string | null;
  tokens_generated?: number | null;
  latency_ms?: number | null;
  metadata?: {
    sources?: RagSource[];
    web_sources?: WebSource[];
    web_images?: WebImage[];
    memories?: Array<{ id: string; title: string; category: string }>;
    tokens_per_second?: number | null;
    stopped?: boolean;
    file_ids?: string[];
    mode?: string;
    thinking?: string | null;
    thinking_ms?: number | null;
    media?: ChatMediaArtifact | null;
    code_canvas?: ChatCodeCanvas | null;
  };
  created_at: string;
  updated_at?: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  custom_instructions: string;
  color: string;
  icon: string;
  conversation_count: number;
  file_count: number;
  memory_count: number;
  created_at: string;
  updated_at: string;
}

export interface LibraryFileItem {
  id: string;
  filename: string;
  mime_type: string;
  file_ext: string;
  size_bytes: number;
  chunk_count: number;
  is_indexed: boolean;
  embedding_model: string | null;
  folder: string;
  created_at: string;
  updated_at: string;
  preview: string;
  extracted_text?: string;
}

export interface ReadyProfile {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  mode: "auto" | "code" | "chat" | "image" | "video";
  temperature: number;
}

export interface InstalledModel {
  name: string;
  family: string;
  parameter_size: string;
  quantization: string;
  size_bytes: number;
  context_length: number | null;
  digest: string;
  modified_at: string;
  is_installed: boolean;
  is_embedding_model: boolean;
  runtime_status: string;
  ram_gb: number;
}

export interface CatalogModel {
  name: string;
  category: string;
  family: string;
  size_label: string;
  ram_gb: number;
  gpu_note: string;
  description: string;
  is_installed: boolean;
  is_embedding_model?: boolean;
}

export interface ModelPreferences {
  default_model: string | null;
  embedding_model: string | null;
  temperature: number;
  top_p: number;
  max_tokens: number;
  context_length: number;
  system_prompt: string;
}

export interface MemoryItem {
  id: string;
  category: string;
  title: string;
  content: string;
  project_id: string | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface VoiceStatus {
  stt: {
    engine: string;
    available: boolean;
    whisper_installed?: boolean;
    browser_fallback?: boolean;
    setup_hint: string | null;
  };
  tts: {
    engine: string;
    binary_found: boolean;
    voices: string[];
    system_voices?: string[];
    piper_voices?: string[];
    available: boolean;
    voices_dir: string;
    setup_hint: string | null;
  };
  offline_only: boolean;
}

export interface DashboardData {
  hardware: {
    cpu_percent: number;
    cpu_cores: number;
    ram_used_gb: number;
    ram_total_gb: number;
    ram_percent: number;
    disk_used_gb: number;
    disk_total_gb: number;
    disk_free_gb: number;
    disk_percent: number;
    gpu: {
      available: boolean;
      name: string | null;
      utilization_percent: number | null;
      memory_used_mb: number | null;
      memory_total_mb: number | null;
    };
  };
  ai: {
    ollama: { running: boolean; version: string | null; url: string; error?: string };
    active_model: string | null;
    loaded_models: string[];
    installed_count: number;
    last_tokens_per_second: number | null;
  };
  services: {
    backend: { healthy: boolean; host: string; uptime_status: string };
    database: {
      healthy: boolean;
      path: string;
      size_bytes: number;
      user_conversations: number;
      user_messages: number;
      user_projects: number;
      user_files: number;
      user_memories: number;
    };
    vector_db: { healthy: boolean; path: string; collections?: number; error?: string };
    network: { offline_mode: boolean; allow_model_downloads: boolean; allow_external: boolean };
  };
  storage_paths: {
    database: string;
    models: string;
    documents: string;
    backups: string;
    vector_db: string;
  };
}

export type ActiveSection =
  | "chat"
  | "code"
  | "images"
  | "videos"
  | "projects"
  | "library"
  | "models"
  | "playground"
  | "memory"
  | "voice"
  | "tools"
  | "dashboard"
  | "settings";
