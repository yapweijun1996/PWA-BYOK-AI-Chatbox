import { backupPreferences, validBackup, type Backup } from "./data-contracts";
import { portableConversation } from "./history-sharing";
import type { Conversation, Settings, WorkspaceProject } from "./types";

export const backupByteLimit = 100 * 1024 * 1024;
export type ExportPlan = {
  groups: { blob: Blob; count: number }[];
  tooLarge: string[];
  omittedServerAddress: boolean;
};

// Each group is a standalone file. Count the bytes we actually download,
// including escaped text, separators and the metadata repeated in each file.
export function planBackupExport(
  chats: Conversation[],
  settings: Settings,
  limit = backupByteLimit,
  exportedAt = new Date().toISOString(),
): ExportPlan {
  const { preferences, omittedServerAddress } = backupPreferences(settings);
  return {
    ...planExport(chats, settings.projects, preferences, limit, exportedAt),
    omittedServerAddress,
  };
}

function conversationProjects(
  chat: Conversation,
  projects: readonly WorkspaceProject[],
) {
  return projects.filter(({ id }) => id === chat.projectId);
}

export function exportConversationBackup(
  chat: Conversation,
  projects: readonly WorkspaceProject[],
  limit = backupByteLimit,
) {
  const { groups } = planExport(
    [chat],
    conversationProjects(chat, projects),
    undefined,
    limit,
    new Date().toISOString(),
  );
  if (!groups.length)
    throw new Error("This conversation exceeds the 100 MiB backup limit.");
  return groups[0].blob;
}

function planExport(
  chats: readonly Conversation[],
  workspaceProjects: readonly WorkspaceProject[],
  preferences: ReturnType<typeof backupPreferences>["preferences"] | undefined,
  limit: number,
  exportedAt: string,
): Pick<ExportPlan, "groups" | "tooLarge"> {
  const projects = workspaceProjects.map(({ id, name }) => ({ id, name }));
  const version = chats.some((chat) => chat.branchVersion === 1) ? 2 : 1;
  if (
    !validBackup({
      version,
      projects,
      settings: preferences,
      conversations: chats,
    })
  )
    throw new Error(
      "Cannot create a restorable backup: invalid workspace records. No data was changed.",
    );
  const metadata = JSON.stringify({
    version,
    exportedAt,
    projects,
    settings: preferences,
  });
  const header = new Blob([metadata.slice(0, -1), ',"conversations":[']);
  const footer = "]}";
  const fixedBytes = header.size + footer.length;
  if (fixedBytes > limit)
    throw new Error(
      "Backup metadata alone exceeds the file limit. No data was changed.",
    );
  const groups: ExportPlan["groups"] = [];
  const tooLarge: string[] = [];
  let parts: BlobPart[] = [header];
  let bytes = fixedBytes;
  let count = 0;
  const finish = () => {
    groups.push({
      blob: new Blob([...parts, footer], { type: "application/json" }),
      count,
    });
    parts = [header];
    bytes = fixedBytes;
    count = 0;
  };
  for (const chat of chats) {
    let record: Blob;
    try {
      record = new Blob([JSON.stringify(portableConversation(chat))]);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      tooLarge.push(chat.title);
      continue;
    }
    if (fixedBytes + record.size > limit) {
      tooLarge.push(chat.title);
      continue;
    }
    if (count && bytes + 1 + record.size > limit) finish();
    if (count) {
      parts.push(",");
      bytes++;
    }
    parts.push(record);
    bytes += record.size;
    count++;
  }
  if (count || !chats.length) finish();
  return { groups, tooLarge };
}

export function downloadBackup(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function readBackupFile(
  file: Blob,
  limit = backupByteLimit,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (file.size > limit)
    throw new Error("Backup exceeds the 100 MiB file limit.");
  const text = await file.text();
  signal?.throwIfAborted();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    /* Use the same localized message for invalid JSON and invalid records. */
  }
  if (!validBackup(data))
    throw new Error("Invalid or unsupported backup file.");
  return data;
}

export async function readConversationBackupFile(
  file: Blob,
  signal?: AbortSignal,
): Promise<Backup> {
  const { version, conversations, projects } = await readBackupFile(
    file,
    undefined,
    signal,
  );
  if (conversations.length !== 1)
    throw new Error("Choose a backup with exactly one conversation.");
  return {
    version,
    conversations,
    projects: conversationProjects(conversations[0], projects ?? []),
  };
}
