import { describe, expect, it } from "vitest";
import {
  exportConversationBackup,
  planBackupExport,
  readBackupFile,
  readConversationBackupFile,
} from "../src/backup";
import { prepareBackupImport } from "../src/backup-import-plan";
import { activePath } from "../src/branches";
import { validBackup } from "../src/data-contracts";
import { defaultSettings, type Conversation } from "../src/types";
import { createWorkspaceSession } from "../src/workspace-session";

const settings = { ...defaultSettings, projects: [{ id: "p", name: "项目" }] };
const file = {
  id: "a",
  name: "笔记.txt",
  mime: "text/plain",
  size: 6,
  data: "笔记",
};
const message = {
  id: "m",
  role: "user" as const,
  content: '📎 "\\\n',
  createdAt: 1,
  attachments: [file],
};
const chat = (id: string): Conversation => ({
  id,
  title: id,
  updatedAt: 1,
  projectId: "p",
  draft: "草稿",
  messages: [message],
});
const chats = [chat("a"), chat("b")];
const plan = (chats: Conversation[], limit?: number) =>
  planBackupExport(chats, settings, limit, "2026-01-01T00:00:00.000Z");

describe("portable v1 backup files", () => {
  it("retains the original draft and attachments while a message edit is active", async () => {
    const editing = {
      ...chat("edit"),
      editState: {
        sourceId: "m",
        originalDraft: "prior",
        originalAttachments: [file],
      },
    };
    expect(
      (await readBackupFile(plan([editing]).groups[0].blob)).conversations,
    ).toEqual([editing]);
    expect(
      validBackup({
        version: 1,
        conversations: [
          {
            ...editing,
            editState: {
              ...editing.editState,
              originalAttachments: [file, file],
            },
          },
        ],
      }),
    ).toBe(false);
  });
  it("uses the same exact byte boundary for import and export, including escaped and multibyte content", async () => {
    const full = plan(chats).groups[0].blob;
    expect(full.size).toBeGreaterThan((await full.text()).length);
    for (const limit of [full.size + 1, full.size]) {
      const { groups } = plan(chats, limit);
      expect(groups).toHaveLength(1);
      expect(
        (await readBackupFile(groups[0].blob, limit)).conversations,
      ).toEqual(chats);
    }
    const smaller = full.size - 1;
    await expect(readBackupFile(full, smaller)).rejects.toThrow(/limit/);
    const split = plan(chats, smaller);
    expect(split.groups).toHaveLength(2);
    expect(split.tooLarge).toEqual([]);
    const restored = await Promise.all(
      split.groups.map(({ blob }) => readBackupFile(blob, smaller)),
    );
    expect(restored.flatMap((group) => group.conversations)).toEqual(chats);
    for (const group of restored) {
      expect(group.projects).toEqual(settings.projects);
      expect(group.settings).not.toHaveProperty("vaults");
    }
  });

  it("names an indivisible conversation and still offers the other complete records", async () => {
    const budget = plan([chats[0]]).groups[0].blob.size;
    const large = { ...chat("large"), draft: "笔".repeat(budget) };
    const result = plan([large, chats[0]], budget);
    expect(result.tooLarge).toEqual(["large"]);
    expect(result.groups).toHaveLength(1);
    expect(
      (await readBackupFile(result.groups[0].blob, budget)).conversations,
    ).toEqual([chats[0]]);
    expect(plan([large], budget).groups).toHaveLength(0);
    expect(
      (await readBackupFile(plan([]).groups[0].blob)).conversations,
    ).toEqual([]);
  });

  it("rejects malformed records rather than treating them as local ID conflicts", () => {
    const c = chats[0];
    for (const conversations of [
      [c, c],
      [{ ...c, id: " " }],
      [{ ...c, messages: [message, message] }],
      [{ ...c, messages: [{ ...message, status: "finished" }] }],
      [{ ...c, messages: [{ ...message, attachments: [file, file] }] }],
      ...[
        { ...file, size: -1 },
        { ...file, size: 0.5 },
        { ...file, size: 0 },
        {
          ...file,
          mime: "image/jpeg",
          data: "data:image/png;base64,YQ==",
          size: 1,
        },
        {
          ...file,
          mime: "image/png",
          data: "data:image/png;base64,??==",
          size: 1,
        },
      ].map((a) => [{ ...c, draftAttachments: [a] }]),
    ])
      expect(validBackup({ version: 1, conversations })).toBe(false);
    expect(
      validBackup({
        version: 1,
        conversations: chats,
        projects: [settings.projects[0], settings.projects[0]],
      }),
    ).toBe(false);
    expect(validBackup({ version: 1, conversations: [c] })).toBe(true);
  });
});

describe("single-conversation backups", () => {
  it("round trips the active and alternate branches, message and draft attachments, and associated project", async () => {
    const image = {
      id: "image",
      name: "attachment.png",
      mime: "image/png",
      size: 68,
      data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUz0AAAAASUVORK5CYII=",
    };
    const branched: Conversation = {
      ...chat("branched"),
      branchVersion: 1,
      activeMessageId: "m",
      preferredBranches: { "": "m" },
      messages: [
        { ...message, parentId: null },
        { ...message, parentId: null, id: "alternate", attachments: [image] },
      ],
      draftAttachments: [image],
      editState: {
        sourceId: "m",
        originalDraft: "original",
        originalAttachments: [file],
      },
    };
    const projects = [
      ...settings.projects,
      { id: "unrelated", name: "Other project" },
    ];
    const blob = exportConversationBackup(
      {
        ...branched,
        cloudHistoryRecipient: "openai",
        cloudHistoryKnownIds: ["m"],
      },
      projects,
    );
    const data = await readBackupFile(blob);
    expect(data).toMatchObject({
      version: 2,
      projects: settings.projects,
      conversations: [branched],
    });
    expect(data).not.toHaveProperty("settings");
    expect(data.conversations[0]).not.toHaveProperty("cloudHistoryRecipient");
    expect(data.conversations[0]).not.toHaveProperty("cloudHistoryKnownIds");
    expect(data.conversations).toHaveLength(1);
    expect(() =>
      exportConversationBackup(branched, projects, blob.size - 1),
    ).toThrow(/limit/);

    const incoming = await readConversationBackupFile(blob);
    const unrelated = { ...chat("unrelated"), projectId: undefined };
    const session = createWorkspaceSession({
      threads: [unrelated],
      active: unrelated.id,
      settings: defaultSettings,
    });
    const transaction = prepareBackupImport(
      {
        ...incoming,
        scope: "conversation",
        existing: new Map(),
        previousSettings: defaultSettings,
      },
      incoming.conversations,
      session.get(),
      false,
    );
    expect(transaction.nextThreads).toEqual([branched, unrelated]);
    expect(activePath(transaction.records[0].next)).toEqual([
      branched.messages[0],
    ]);
    expect(transaction.nextSettings).toEqual({
      ...defaultSettings,
      projects: settings.projects,
    });
    expect(transaction.nextActive).toBe(unrelated.id);
  });

  it("accepts a legacy one-conversation backup and imports only its associated project", async () => {
    const legacy = planBackupExport([chats[0]], {
      ...settings,
      projects: [...settings.projects, { id: "other", name: "Other project" }],
    });
    const incoming = await readConversationBackupFile(legacy.groups[0].blob);
    expect(incoming).toEqual({
      version: 1,
      conversations: [chats[0]],
      projects: settings.projects,
    });
    const session = createWorkspaceSession({
      threads: [chats[0]],
      active: chats[0].id,
      settings: defaultSettings,
    });
    const skipped = prepareBackupImport(
      {
        ...incoming,
        scope: "conversation",
        existing: new Map([[chats[0].id, chats[0]]]),
        previousSettings: defaultSettings,
      },
      [],
      session.get(),
      false,
    );
    expect(skipped.changeSettings).toBe(false);
    expect(skipped.nextThreads).toEqual([chats[0]]);
  });

  it("rejects empty and multi-conversation files at the sidebar entry", async () => {
    for (const records of [[], chats]) {
      await expect(
        readConversationBackupFile(plan(records).groups[0].blob),
      ).rejects.toThrow(/exactly one conversation/);
    }
  });
});
