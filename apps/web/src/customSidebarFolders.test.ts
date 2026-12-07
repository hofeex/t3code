import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { groupThreadsIntoCustomFolders } from "./customSidebarFolders";

const thread = (id: string) => ({ id }) as EnvironmentThreadShell;

describe("groupThreadsIntoCustomFolders", () => {
  it("shows folders and chats in the user's order", () => {
    const groups = groupThreadsIntoCustomFolders(
      {
        folders: [
          { id: "work", name: "Work", collapsed: false },
          { id: "private", name: "Private", collapsed: false },
        ],
        threadFolder: { a: "work", b: "work", c: "work", d: "private" },
        generalName: "General",
        generalCollapsed: false,
        generalIndex: 0,
        threadOrder: { work: ["c", "a", "gone"] },
      },
      [],
      ["a", "b", "c", "d", "e"].map(thread),
    );
    expect(groups.map((group) => group.id)).toEqual(["general", "work", "private"]);
    // "b" was never placed, so it leads; placed chats follow in the saved order.
    expect(groups[1]!.threads.map((entry) => entry.id)).toEqual(["b", "c", "a"]);
    expect(groups[0]!.threads.map((entry) => entry.id)).toEqual(["e"]);
  });
});
