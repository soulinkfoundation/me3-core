import { describe, expect, it } from "vitest";
import { planFolderImport } from "./notesFolderImport";

const file = (webkitRelativePath: string) => ({ name: webkitRelativePath.split("/").pop()!, size: 1, webkitRelativePath });

describe("planFolderImport", () => {
  it("reads a Notes/Files layout as projects, note folders and Files folders", () => {
    const plan = planFolderImport([
      file("ME3 import/Notes/Kieran of Earth/Channel/01 The Hand.md"),
      file("ME3 import/Notes/Kieran of Earth/Old writing/atmom/Chapter 1.md"),
      file("ME3 import/Notes/Personal/Garden.md"),
      file("ME3 import/Notes/Loose.md"),
      file("ME3 import/Files/Kieran of Earth/Art memes/1.png"),
      file("ME3 import/Notes/Personal/photo.jpg"),
      file("ME3 import/README.md"),
      file("ME3 import/Files/.DS_Store"),
    ]);
    expect(plan.layout).toBe("staged");
    expect(plan.notes.map(({ project, folder, title }) => ({ project, folder, title }))).toEqual([
      { project: "Kieran of Earth", folder: "Channel", title: "01 The Hand" },
      { project: "Kieran of Earth", folder: "Old writing / atmom", title: "Chapter 1" },
      { project: null, folder: null, title: "Loose" },
      { project: "Personal", folder: null, title: "Garden" },
    ]);
    expect(plan.files.map((entry) => entry.folders)).toEqual([
      ["Kieran of Earth", "Art memes"],
      ["Notes attachments", "Personal"],
    ]);
    expect(plan.projects).toEqual(["Kieran of Earth", "Personal"]);
  });

  it("folds folders below two levels into the note folder and keeps clashing titles apart", () => {
    const plan = planFolderImport([
      file("x/Notes/K/Old writing/Videogame/Part one/Rough notes/Intro.md"),
      file("x/Notes/K/Old writing/Videogame/Part two/Intro.md"),
      file("x/Notes/K/Old writing/Videogame/Intro.md"),
    ]);
    expect(plan.notes.map(({ folder, title }) => `${folder} :: ${title}`)).toEqual([
      "Old writing / Videogame :: Intro",
      "Old writing / Videogame :: Intro (Part one / Rough notes)",
      "Old writing / Videogame :: Intro (Part two)",
    ]);
  });

  it("reads any other folder as is and skips hidden folders", () => {
    const plan = planFolderImport([
      file("secondbrain/2.projects/music/How I be.md"),
      file("secondbrain/2.projects/music/attachments/demo.m4a"),
      file("secondbrain/.obsidian/workspace.json"),
      file("secondbrain/.trash/old.md"),
    ]);
    expect(plan.layout).toBe("as-is");
    expect(plan.notes).toMatchObject([{ project: "2.projects", folder: "music", title: "How I be" }]);
    expect(plan.files).toMatchObject([{ folders: ["secondbrain", "2.projects", "music", "attachments"] }]);
  });
});
