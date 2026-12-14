// The spreadsheet engine (Univer) behind the Files sheet editor. It is large, so it is only
// loaded when a sheet is opened for editing.

import { isSheetChange, type SheetBook } from "./sheetWorkbook";

export type SheetEngine = {
  /** The workbook as it stands now. */
  snapshot(): SheetBook;
  /** Called each time the workbook is changed. */
  onChange(listener: () => void): void;
  dispose(): void;
};

export async function openSheetEngine(
  container: HTMLElement,
  book: SheetBook,
  options: { dark: boolean },
): Promise<SheetEngine> {
  const [{ createUniver, LocaleType }, { UniverSheetsCorePreset }, locale] = await Promise.all([
    import("@univerjs/presets"),
    import("@univerjs/preset-sheets-core"),
    import("@univerjs/preset-sheets-core/locales/en-US"),
    import("@univerjs/preset-sheets-core/lib/index.css"),
  ]);
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: locale.default },
    presets: [UniverSheetsCorePreset({ container })],
  });
  univerAPI.toggleDarkMode(options.dark);
  univerAPI.createWorkbook(book as never);

  return {
    snapshot: () => univerAPI.getActiveWorkbook()!.save() as unknown as SheetBook,
    onChange(listener) {
      univerAPI.addEvent(univerAPI.Event.CommandExecuted, (event) => {
        if (isSheetChange({ type: Number(event.type), id: String(event.id || "") })) listener();
      });
    },
    dispose: () => univer.dispose(),
  };
}
