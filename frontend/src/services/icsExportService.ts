import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { fetchItemIcs } from "../api/client";

export async function exportItemIcs(itemId: string): Promise<void> {
  const { content, filename } = await fetchItemIcs(itemId);
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, "_");
  const targetFile = new File(Paths.cache, safeName);
  targetFile.create({ overwrite: true });
  targetFile.write(content);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Native file sharing is not available on this device.");
  }

  await Sharing.shareAsync(targetFile.uri, {
    mimeType: "text/calendar",
    UTI: "public.calendar-event",
    dialogTitle: "Export to Calendar (.ics)",
  });
}
