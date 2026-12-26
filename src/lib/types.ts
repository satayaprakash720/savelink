export type PublicUser = {
  id: string;
  name: string;
  username: string;
  email: string;
  createdAt: string;
};

export type GroupRole = "owner" | "member";

export type Group = {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  role: GroupRole;
  memberCount: number;
  itemCount: number;
  createdAt: string;
};

export type GroupMember = {
  id: string;
  name: string;
  email: string;
  role: GroupRole;
  joinedAt: string;
};

export type FriendProfile = {
  id: string;
  name: string;
  username: string;
  createdAt: string;
};

export type FriendRequest = {
  user: FriendProfile;
  direction: "incoming" | "outgoing";
  createdAt: string;
};

export type Friend = FriendProfile & {
  friendsSince: string;
  itemCount: number;
  fileCount: number;
};

export type FriendFile = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type FriendsOverview = {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
};

export type ItemStatus =
  | "processing"
  | "ready"
  | "partial"
  | "needs_transcript"
  | "failed";

export type ItemKind = "video" | "article" | "page";

export type Platform =
  | "youtube"
  | "tiktok"
  | "instagram"
  | "facebook"
  | "x"
  | "linkedin"
  | "reddit"
  | "spotify"
  | "website";

export type Item = {
  id: string;
  userId: string;
  groupId: string | null;
  url: string;
  canonicalUrl: string;
  platform: Platform;
  kind: ItemKind;
  title: string;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  transcript: string | null;
  transcriptSource: string | null;
  transcriptLanguage: string | null;
  summary: string | null;
  summaryEn: string | null;
  keyPoints: string[];
  actionSteps: string[];
  keywords: string[];
  language: string | null;
  note: string | null;
  status: ItemStatus;
  statusMessage: string | null;
  addedByName: string;
  groupName: string | null;
  groupOwnerId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
};

export type StoredItem = Item & {
  embedding: number[] | null;
};

export type Analysis = {
  platform: Platform;
  kind: ItemKind;
  title: string;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  transcript: string | null;
  transcriptSource: string | null;
  transcriptLanguage: string | null;
  summary: string | null;
  summaryEn: string | null;
  keyPoints: string[];
  actionSteps: string[];
  keywords: string[];
  language: string | null;
  embedding: number[] | null;
  status: Exclude<ItemStatus, "processing">;
  statusMessage: string | null;
};

export type SearchResponse = {
  items: Item[];
  query: string;
  mode: "browse" | "keyword" | "semantic";
  semanticAvailable: boolean;
};

export type ApiError = {
  error: string;
};

export type RecapLength = "short" | "detailed";

export type RecapResult = {
  length: RecapLength;
  source: "ai" | "local";
  tldr: string;
  points: string[];
  words: number;
  minutes: number;
};

export type WebPick = {
  title: string;
  url: string;
  snippet: string;
  domain: string;
};

export type WebSearchProvider = "google" | "duckduckgo";

export type AssistantSource = {
  /** Citation ref used in answers, e.g. "S1". */
  ref: string;
  kind: "item" | "file";
  title: string;
  snippet: string;
  /** Internal item id when the source is a saved link. */
  itemId?: string;
  /** Internal file id when the source is an uploaded file. */
  fileId?: string;
  /** 1-based page number for PDFs; null for other text files and links. */
  page?: number | null;
  /** In-app link to open the source item, or the authenticated file download. */
  href: string;
};

export type AssistantCoachStat = {
  label: string;
  value: string;
};

export type AssistantCoachNote = {
  title: string;
  excerpt: string;
};

export type AssistantCoachPlan = {
  topic: string;
  level: "starting" | "building" | "strong";
  levelLabel: string;
  snapshot: string;
  stats: AssistantCoachStat[];
  notes: AssistantCoachNote[];
  strengths: string[];
  gaps: string[];
  /** Raw labels for covered / missing framework areas (useful for AI merging). */
  coveredAreas: string[];
  gapAreas: string[];
  nextSteps: string[];
};

export type AssistantResponse = {
  reply: string;
  items: Item[];
  picks: WebPick[];
  suggestions: string[];
  mode: "ai" | "local";
  saved?: boolean;
  intent?: string;
  /** Grounded passages ("Ask Your Nest") backing this reply. */
  sources?: AssistantSource[];
  /** Structured learning analysis for "improve my knowledge of …" requests. */
  coach?: AssistantCoachPlan;
  /** Which public search provider supplied the web picks, when any. */
  webProvider?: WebSearchProvider;
};

export type FileStatus = "uploading" | "complete";

export type StoredFile = {
  id: string;
  userId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  chunkSize: number;
  totalChunks: number;
  uploadedBytes: number;
  status: FileStatus;
  shareToken: string | null;
  expiresAt: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type SharedFilePublic = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: string | null;
  createdAt: string;
  uploaderName: string;
};
